import type { SupabaseClient } from "@supabase/supabase-js";

export const AUTO_PUBLISH_CONFIRM_MESSAGE = "اول کاربر باید تأیید کند.";
export const AUTO_PUBLISH_MIGRATION_MESSAGE = "اول SQL تنظیمات را در Supabase اجرا کن.";
export const AUTO_PUBLISH_SAVE_FAILED_MESSAGE = "ذخیرهٔ تنظیم انجام نشد.";

/** Default is off: a missing row, a missing column or a read error all mean off. */
export async function loadAutoPublish(svc: SupabaseClient, ownerId: string): Promise<boolean> {
  try {
    const { data, error } = await svc.from("instagram_entitlements")
      .select("assistant_auto_publish").eq("owner_id", ownerId).maybeSingle();
    if (error) return false;
    return (data as { assistant_auto_publish?: unknown } | null)?.assistant_auto_publish === true;
  } catch {
    return false;
  }
}

/** Saves the switch for one user only. */
export async function saveAutoPublish(
  svc: SupabaseClient,
  ownerId: string,
  enabled: boolean,
): Promise<{ ok: true; autoPublish: boolean } | { ok: false; code: string; message: string }> {
  const { data, error } = await svc.from("instagram_entitlements")
    .update({ assistant_auto_publish: enabled === true, updated_at: new Date().toISOString() })
    .eq("owner_id", ownerId)
    .select("assistant_auto_publish")
    .maybeSingle();
  if (error || !data) {
    if (/column|schema cache/i.test(error?.message ?? "")) {
      return { ok: false, code: "SETTINGS_MIGRATION_REQUIRED", message: AUTO_PUBLISH_MIGRATION_MESSAGE };
    }
    return { ok: false, code: "SETTINGS_SAVE_FAILED", message: AUTO_PUBLISH_SAVE_FAILED_MESSAGE };
  }
  return { ok: true, autoPublish: (data as { assistant_auto_publish?: unknown }).assistant_auto_publish === true };
}
