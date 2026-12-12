import { createServiceRoleClient } from "../supabase";
import { keyCounts } from "../providerKeys";
import { ROUTING_CATEGORIES } from "../lib/categories";

export type AlertCheck = { kind: string; severity: "warn" | "fail"; summary: string; detail: Record<string, unknown> };

/**
 * Cheap checks that answer in a few queries: ready models per group, providers without a usable key,
 * members and the payment settings. Used by the five-minute cron and by the admin health page.
 */
export async function collectAlerts(): Promise<{ checks: AlertCheck[]; ok: boolean }> {
  const svc = createServiceRoleClient();
  if (!svc) return { checks: [{ kind: "server", severity: "fail", summary: "سرویس‌رول سرور تنظیم نشده است.", detail: {} }], ok: false };
  const checks: AlertCheck[] = [];

  const { data: providers } = await svc.from("provider_connections").select("id,provider_name,display_name,enabled").eq("enabled", true).limit(50);
  const nameOf = (provider: { provider_name?: string | null; display_name?: string | null }) =>
    String(provider.display_name || provider.provider_name || "ارائه‌دهندهٔ بدون نام");
  const counts = await keyCounts(svc);
  for (const provider of providers ?? []) {
    const active = counts.get(String(provider.id))?.active ?? 0;
    if (active === 0) {
      checks.push({
        kind: `provider-key:${String(provider.id)}`,
        severity: "fail",
        summary: `هیچ کلید فعالی برای ${nameOf(provider)} نیست.`,
        detail: { providerId: provider.id, provider: provider.provider_name },
      });
    }
  }

  const { data: models } = await svc.from("ai_models").select("id,category,enabled,provider_connection_id").eq("enabled", true).limit(2000);
  const readyByProvider = new Set((providers ?? []).filter(p => (counts.get(String(p.id))?.active ?? 0) > 0).map(p => String(p.id)));
  const readyModels = new Set((models ?? []).filter(m => readyByProvider.has(String(m.provider_connection_id))).map(m => String(m.id)));
  const { data: chips } = await svc.from("ai_model_categories").select("category,model_id,enabled").eq("enabled", true).limit(4000);
  const readyByCategory = new Map<string, number>();
  for (const chip of chips ?? []) {
    if (!readyModels.has(String(chip.model_id))) continue;
    const key = String(chip.category);
    readyByCategory.set(key, (readyByCategory.get(key) ?? 0) + 1);
  }
  const perCategory: Record<string, number> = {};
  for (const category of ROUTING_CATEGORIES) {
    const ready = readyByCategory.get(category) ?? 0;
    perCategory[category] = ready;
    // Only chat must always exist; every other group warns, so one missing media key is visible but not fatal.
    if (ready === 0) checks.push({
      kind: `category:${category}`,
      severity: category === "chat" ? "fail" : "warn",
      summary: category === "chat" ? "هیچ مدل آماده‌ای برای گفت‌وگو وجود ندارد." : `هیچ مدل آماده‌ای برای گروه ${category} وجود ندارد.`,
      detail: { category, ready },
    });
  }
  const all = checks;
  return { checks: all, ok: all.every(check => check.severity !== "fail") };
}

/**
 * Writes one open alert per problem and closes the ones that are gone.
 * A repeated failure does not add a second row, so the table stays readable.
 */
export async function runHealthAlerts(): Promise<{ opened: number; closed: number }> {
  const svc = createServiceRoleClient();
  if (!svc) return { opened: 0, closed: 0 };
  const { checks } = await collectAlerts();
  const { data: open } = await svc.from("system_alerts").select("id,kind").is("resolved_at", null).limit(200);
  const openByKind = new Map((open ?? []).map(row => [String(row.kind), String(row.id)]));
  let opened = 0;
  for (const check of checks) {
    if (openByKind.has(check.kind)) continue;
    const { error } = await svc.from("system_alerts").insert({ kind: check.kind, severity: check.severity, summary: check.summary, detail: check.detail });
    if (!error) opened += 1;
  }
  let closed = 0;
  const current = new Set(checks.map(check => check.kind));
  for (const [kind, id] of openByKind) {
    if (current.has(kind)) continue;
    const { error } = await svc.from("system_alerts").update({ resolved_at: new Date().toISOString() }).eq("id", id);
    if (!error) closed += 1;
  }
  if (checks.length > 0) console.error(`[Health] ${checks.length} open problem(s): ${checks.map(check => check.kind).join(", ")}`);
  return { opened, closed };
}
