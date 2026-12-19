import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { readBody, requireMember } from "../lib/api";
import { decryptSecret, encryptSecret } from "../providerSecrets";
import { tokenEnd } from "../integrations/github";
import { normalizeTursoUrl, ownedTursoRow, tursoCreateProbe, tursoPublicState, tursoTest } from "./turso";

const tursoAad = (ownerId: string) => `sk|member_turso|${ownerId}`;
const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

type Row = { id: string; owner_id: string; url: string; encrypted_token: string; token_end: string; status: string; last_tested_at: string | null; last_error: string | null };

/** Member Turso: own row, own token, own database. SK Team data never passes this way. */
export function registerTursoRoutes(app: Hono<AppEnv>): void {
  app.get("/api/turso", async c => {
    const session = await requireMember(c);
    const { data, error } = await session.client.from("member_turso")
      .select("owner_id,url,token_end,status,last_tested_at,last_error")
      .eq("owner_id", session.user.id).maybeSingle();
    if (error) {
      return c.json({
        turso: tursoPublicState(null, { readError: error.message }),
        lastError: error.message,
        error: "TURSO_READ_FAILED",
        detail: "خواندن وضعیت Turso انجام نشد؛ پایگاه‌داده دسترسی این جدول را نداد.",
      }, 502);
    }
    return c.json({
      turso: tursoPublicState(data ? {
        url: String(data.url), token_end: String(data.token_end),
        last_tested_at: data.last_tested_at, status: String(data.status), last_error: data.last_error,
      } : null),
      lastError: data?.last_error ?? null,
    });
  });

  app.post("/api/turso", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const url = normalizeTursoUrl(text(body.url, 300));
    const token = text(body.token, 4_000);
    if (!url || !token) {
      return c.json({ error: "INVALID_TURSO_INPUT", detail: "نشانی libsql و توکن پایگاه را کامل وارد کن؛ هر دو لازم است." }, 400);
    }
    const test = await tursoTest(fetch, { url, token });
    if (!test.ok) return c.json({ error: "TURSO_TEST_FAILED", detail: `Turso وصل نشد: ${test.message}` }, 422);
    const encrypted = await encryptSecret(token, tursoAad(session.user.id));
    if (!encrypted) return c.json({ error: "SECRET_ENCRYPTION_NOT_CONFIGURED", detail: "رمزنگاری توکن روی سرور تنظیم نشده است." }, 503);
    const { error } = await session.client.from("member_turso").upsert({
      owner_id: session.user.id,
      url,
      encrypted_token: encrypted,
      token_end: tokenEnd(token),
      status: "active",
      last_tested_at: new Date().toISOString(),
      last_error: null,
    }, { onConflict: "owner_id" });
    if (error) return c.json({ error: "TURSO_SAVE_FAILED", detail: `ذخیرهٔ اتصال Turso انجام نشد: ${error.message}` }, 502);
    return c.json({ connected: true, url, tokenEnd: tokenEnd(token) });
  });

  app.post("/api/turso/test", async c => {
    const session = await requireMember(c);
    const { data } = await session.client.from("member_turso").select("*").eq("owner_id", session.user.id).maybeSingle();
    const row = ownedTursoRow(data as Row | null, session.user.id);
    if (!row) return c.json({ error: "TURSO_NOT_CONNECTED", detail: "Turso وصل نیست: اول نشانی و توکن پایگاه را ذخیره کن." }, 404);
    const token = await decryptSecret(String(row.encrypted_token), tursoAad(session.user.id));
    if (!token) return c.json({ error: "TURSO_TOKEN_UNREADABLE", detail: "توکن ذخیره‌شده قابل خواندن نیست؛ توکن را دوباره وارد کن." }, 409);
    const result = await tursoTest(fetch, { url: String(row.url), token });
    await session.client.from("member_turso").update({
      status: result.ok ? "active" : "error", last_tested_at: new Date().toISOString(), last_error: result.ok ? null : result.message,
    }).eq("owner_id", session.user.id);
    return c.json({
      ok: result.ok,
      message: result.message,
      ...(result.ok ? {} : { detail: `Turso پاسخ نداد: ${result.message}` }),
    }, result.ok ? 200 : 422);
  });

  // The sample table lives in the member's own database.
  app.post("/api/turso/probe", async c => {
    const session = await requireMember(c);
    const { data } = await session.client.from("member_turso").select("*").eq("owner_id", session.user.id).maybeSingle();
    const row = ownedTursoRow(data as Row | null, session.user.id);
    if (!row) return c.json({ error: "TURSO_NOT_CONNECTED", detail: "Turso وصل نیست: اول نشانی و توکن پایگاه را ذخیره کن." }, 404);
    const token = await decryptSecret(String(row.encrypted_token), tursoAad(session.user.id));
    if (!token) return c.json({ error: "TURSO_TOKEN_UNREADABLE", detail: "توکن ذخیره‌شده قابل خواندن نیست؛ توکن را دوباره وارد کن." }, 409);
    const result = await tursoCreateProbe(fetch, { url: String(row.url), token });
    return c.json({
      ok: result.ok, table: "_sk_probe", message: result.message,
      ...(result.ok ? {} : { detail: `ساخت جدول نمونه انجام نشد: ${result.message}` }),
    }, result.ok ? 200 : 422);
  });

  app.delete("/api/turso", async c => {
    const session = await requireMember(c);
    const { data } = await session.client.from("member_turso").delete().eq("owner_id", session.user.id).select("owner_id").maybeSingle();
    if (!data) return c.json({ error: "TURSO_NOT_CONNECTED" }, 404);
    return c.body(null, 204);
  });
}
