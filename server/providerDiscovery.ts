import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "./supabase";
import { ROUTING_CATEGORIES, normalizeCategory } from "./lib/categories";
import { listProviderModels } from "./providers/modelList";
import { decryptSecret, providerKeyAad } from "./providerSecrets";
import { cacheSet } from "./turso";

type ClaimedKey = {
  r_id: string;
  r_ciphertext: string;
  r_key_version: number;
  r_label: string;
};

type ProviderModel = {
  id?: string;
  name?: string;
  description?: string;
  capabilities?: Record<string, unknown>;
};

export type DiscoveryResult = {
  discovered: number;
  autoChatModel: string | null;
  error: string | null;
};

export { classifyModelName as classifyModel } from "./lib/categories";

function firstClaim(data: unknown): ClaimedKey | null {
  if (!Array.isArray(data) || data.length === 0) return null;
  return data[0] as ClaimedKey;
}

async function claimReadableKey(
  service: SupabaseClient,
  providerId: string,
): Promise<{ id: string; plaintext: string } | null> {
  const { data, error } = await service.rpc("claim_provider_key", {
    p_provider_id: providerId,
    p_exclude: [],
  });
  if (error) return null;
  const claim = firstClaim(data);
  if (!claim) return null;
  const plaintext = await decryptSecret(
    claim.r_ciphertext,
    providerKeyAad(claim.r_id, providerId),
  );
  if (!plaintext) return null;
  return { id: claim.r_id, plaintext };
}

async function reportKey(
  service: SupabaseClient,
  keyId: string,
  status: number,
  error: string | null,
): Promise<void> {
  await service.rpc("report_provider_key_result", {
    p_key_id: keyId,
    p_status: status,
    p_tokens: 0,
    p_retry_after_seconds: null,
    p_error: error,
  });
}

export async function testProviderConnection(providerId: string): Promise<{
  ok: boolean;
  status: number;
  error: string | null;
}> {
  const service = createServiceRoleClient();
  if (!service) {
    return { ok: false, status: 0, error: "SERVICE_ROLE_NOT_CONFIGURED" };
  }

  const { data: provider } = await service
    .from("provider_connections")
    .select("id,endpoint")
    .eq("id", providerId)
    .maybeSingle();

  if (!provider?.endpoint) {
    return { ok: false, status: 0, error: "PROVIDER_NOT_FOUND" };
  }

  const claimed = await claimReadableKey(service, providerId);
  if (!claimed) {
    return { ok: false, status: 0, error: "NO_READABLE_KEY" };
  }

  let status = 0;
  let error: string | null = null;

  try {
    const response = await fetch(
      `${String(provider.endpoint).replace(/\/+$/, "")}/models`,
      {
        headers: { Authorization: `Bearer ${claimed.plaintext}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
    status = response.status;
    if (!response.ok) {
      error = `HTTP_${response.status}`;
    }
  } catch (caught) {
    error =
      caught instanceof Error
        ? caught.message.slice(0, 240)
        : "PROVIDER_TEST_FAILED";
  }

  await reportKey(service, claimed.id, status, error);
  await service
    .from("provider_connections")
    .update({
      health_status: status >= 200 && status < 300 ? "healthy" : "error",
      last_tested_at: new Date().toISOString(),
      last_error: error,
    })
    .eq("id", providerId);

  return { ok: status >= 200 && status < 300, status, error };
}

export async function autoSelectChatModel(
  service: SupabaseClient,
  providerId: string,
): Promise<string | null> {
  const { data: existing } = await service
    .from("ai_model_categories")
    .select("id")
    .eq("category", "chat")
    .eq("enabled", true)
    .limit(1);

  if ((existing ?? []).length > 0) return null;

  const { data: model } = await service
    .from("ai_models")
    .select("id,catalog_key")
    .eq("provider_connection_id", providerId)
    .eq("category", "chat")
    .eq("availability_status", "available")
    .order("catalog_key", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!model) return null;

  await service
    .from("ai_models")
    .update({ enabled: true, visible_to_member: true })
    .eq("id", model.id);

  await service
    .from("ai_model_categories")
    .update({ is_default: false })
    .eq("category", "chat")
    .eq("is_default", true);
  await service
    .from("ai_model_categories")
    .upsert(
      { category: "chat", model_id: model.id, sort_order: 10, enabled: true, is_default: true },
      { onConflict: "category,model_id" },
    );

  await service
    .from("provider_connections")
    .update({ default_model: model.catalog_key })
    .eq("id", providerId)
    .is("default_model", null);

  return String(model.catalog_key);
}

export async function discoverProviderModels(
  providerId: string,
): Promise<DiscoveryResult> {
  const service = createServiceRoleClient();
  if (!service) {
    return { discovered: 0, autoChatModel: null, error: "SERVICE_ROLE_NOT_CONFIGURED" };
  }

  const { data: provider } = await service
    .from("provider_connections")
    .select("id,endpoint")
    .eq("id", providerId)
    .maybeSingle();

  if (!provider?.endpoint) {
    return { discovered: 0, autoChatModel: null, error: "PROVIDER_NOT_FOUND" };
  }

  const claimed = await claimReadableKey(service, providerId);
  if (!claimed) {
    return { discovered: 0, autoChatModel: null, error: "NO_READABLE_KEY" };
  }

  try {
    // One adapter for every provider: Cloudflare Workers AI answers its search API, the rest /models.
    const listing = await listProviderModels({ provider_name: String((provider as { provider_name?: string }).provider_name ?? ""), endpoint: String(provider.endpoint) }, claimed.plaintext);

    await reportKey(
      service,
      claimed.id,
      listing.status,
      listing.error,
    );

    if (!listing.ok) {
      return { discovered: 0, autoChatModel: null, error: listing.error ?? "PROVIDER_LIST_FAILED" };
    }
    const categoriesByKey = new Map(listing.models.map(model => [model.key, model.categories]));

    const rows: Array<Record<string, unknown>> = listing.models.map(model => ({
      provider_connection_id: providerId,
      catalog_key: model.key,
      capabilities: model.capabilities,
      category: model.categories[0] ?? "chat",
      availability_status: "available",
      source: "provider-catalog",
      discovered_at: new Date().toISOString(),
      description: model.description,
    }));

    if (rows.length > 0) {
      const { error } = await service
        .from("ai_models")
        .upsert(rows, { onConflict: "provider_connection_id,catalog_key" });

      if (error) {
        return { discovered: 0, autoChatModel: null, error: "MODEL_CATALOG_SAVE_FAILED" };
      }

      // The chain reads ai_model_categories, so every discovered model must enter its category list.
      const { data: savedModels } = await service
        .from("ai_models")
        .select("id,catalog_key,category")
        .eq("provider_connection_id", providerId)
        .limit(1000);
      const categoryRows = (savedModels ?? [])
        .flatMap((row) => {
          const key = String((row as { catalog_key?: string }).catalog_key ?? "");
          const groups = categoriesByKey.get(key) ?? [normalizeCategory((row as { category?: string }).category) ?? "chat"];
          return groups.map(category => ({ model_id: String((row as { id: string }).id), category, sort_order: 100, enabled: true }));
        })
        .filter((row) => ROUTING_CATEGORIES.includes(row.category as never));
      if (categoryRows.length > 0) {
        await service.from("ai_model_categories").upsert(categoryRows, { onConflict: "category,model_id" });
      }

      await cacheSet(
        `catalog:${providerId}`,
        rows.map((row) => ({ key: row.catalog_key, category: row.category })),
        1800,
      );
    }

    const autoChatModel = await autoSelectChatModel(service, providerId);

    await service
      .from("provider_connections")
      .update({
        health_status: "healthy",
        last_tested_at: new Date().toISOString(),
        last_error: null,
      })
      .eq("id", providerId);

    return { discovered: rows.length, autoChatModel, error: null };
  } catch (caught) {
    const message =
      caught instanceof Error
        ? caught.message.slice(0, 240)
        : "PROVIDER_DISCOVERY_FAILED";

    await reportKey(service, claimed.id, 0, message);
    await service
      .from("provider_connections")
      .update({
        health_status: "error",
        last_tested_at: new Date().toISOString(),
        last_error: message,
      })
      .eq("id", providerId);

    return { discovered: 0, autoChatModel: null, error: "PROVIDER_DISCOVERY_FAILED" };
  }
}
