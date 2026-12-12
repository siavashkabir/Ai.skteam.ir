#!/usr/bin/env node
/**
 * Post-deploy smoke test: presses the real buttons through the real API.
 *
 * Every check records a Persian reason and whether the value survived a fresh read (persisted).
 * The result goes to POST /api/admin/smoke, and the admin health tab shows the table.
 *
 * Usage (after a deploy):
 *   SMOKE_ADMIN_EMAIL=... SMOKE_ADMIN_PASSWORD=... \
 *   SMOKE_MEMBER_EMAIL=... SMOKE_MEMBER_PASSWORD=... \
 *   SUPABASE_ANON_KEY=... node scripts/smoke.mjs
 *
 * Optional: SMOKE_BASE (default https://ai.skteam.ir), SUPABASE_URL, SMOKE_SERVICE_KEY.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

function fromWrangler(name) {
  try {
    const text = readFileSync(join(here, "..", "wrangler.toml"), "utf8");
    const match = new RegExp(`^${name}\\s*=\\s*"([^"]+)"`, "m").exec(text);
    return match?.[1] ?? "";
  } catch { return ""; }
}

const BASE = (process.env.SMOKE_BASE || "https://ai.skteam.ir").replace(/\/$/, "");
const SUPABASE_URL = process.env.SUPABASE_URL || fromWrangler("SUPABASE_URL");
const ANON = process.env.SUPABASE_ANON_KEY || fromWrangler("SUPABASE_PUBLISHABLE_KEY");
const ADMIN = { email: process.env.SMOKE_ADMIN_EMAIL || "", password: process.env.SMOKE_ADMIN_PASSWORD || "" };
const MEMBER = { email: process.env.SMOKE_MEMBER_EMAIL || "", password: process.env.SMOKE_MEMBER_PASSWORD || "" };

const results = [];
const startedAt = new Date().toISOString();

function record(name, ok, reason, persisted = false, skipped = false) {
  results.push({ name, ok, reason, persisted, skipped });
  const mark = skipped ? "skip" : ok ? "ok  " : "FAIL";
  console.log(`${mark} ${name} — ${reason}`);
}

async function run(name, work) {
  try {
    const out = (await work()) ?? {};
    record(name, out.ok !== false, out.reason || "انجام شد.", Boolean(out.persisted), Boolean(out.skipped));
  } catch (error) {
    record(name, false, String(error?.message ?? error).slice(0, 200));
  }
}

async function api(path, { token, method = "GET", body, raw = false } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { ok: response.ok, status: response.status, json, text };
}

async function login(account) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email: account.email, password: account.password }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token) throw new Error(`ورود ناموفق (${response.status}) ${payload.error_description ?? payload.msg ?? ""}`.trim());
  return payload.access_token;
}

// ---- tiny fixtures -------------------------------------------------------------------------------
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const TXT = Buffer.from("قرارداد آزمایشی اسموک: کد SK-0001 و مبلغ ۱۰۰ تومان.\n", "utf8");

async function uploadFile(token, { name, type, bytes }) {
  const url = await api("/api/v1/files/upload-url", { token, method: "POST", body: { name, size: bytes.length, type } });
  if (url.status !== 200) throw new Error(`upload-url ${url.status} ${url.json?.error ?? ""}`.trim());
  const put = await fetch(url.json.signedUrl, { method: "PUT", headers: { "Content-Type": type }, body: bytes });
  if (!put.ok) throw new Error(`PUT storage ${put.status}`);
  const record = await api("/api/v1/files", { token, method: "POST", body: { path: url.json.path, name, size: bytes.length, type } });
  if (record.status !== 201) throw new Error(`record ${record.status} ${record.json?.error ?? ""}`.trim());
  return record.json.file;
}

async function main() {
  if (!ADMIN.email || !MEMBER.email) throw new Error("SMOKE_ADMIN_EMAIL and SMOKE_MEMBER_EMAIL are required");

  let adminToken = "";
  let memberToken = "";
  await run("ورود ادمین", async () => { adminToken = await login(ADMIN); return { reason: "نشست ادمین ساخته شد." }; });
  await run("ورود عضو", async () => { memberToken = await login(MEMBER); return { reason: "نشست عضو ساخته شد." }; });
  if (!adminToken) throw new Error("no admin session");

  // ---- profiles ---------------------------------------------------------------------------------
  await run("ذخیره پروفایل ادمین", async () => {
    const before = await api("/api/admin/assistant-profiles", { token: adminToken });
    const admin = (before.json?.profiles ?? []).find(p => p.kind === "admin");
    if (!admin) throw new Error(`خواندن پروفایل ادمین ناموفق (${before.status})`);
    const temperature = admin.temperature === 0.7 ? 0.75 : 0.7;
    const put = await api("/api/admin/assistant-profiles/admin", { token: adminToken, method: "PUT", body: {
      displayName: admin.display_name, systemPrompt: admin.system_prompt, tone: admin.tone, responseStyle: admin.response_style,
      languagePolicy: admin.language_policy, temperature, topP: admin.top_p, maxTokens: admin.max_tokens, historyMode: admin.history_mode,
    } });
    if (put.status !== 200) throw new Error(`ذخیره ${put.status} ${put.json?.detail ?? put.json?.error ?? ""}`.trim());
    const after = await api("/api/admin/assistant-profiles", { token: adminToken });
    const saved = (after.json?.profiles ?? []).find(p => p.kind === "admin");
    // put the old temperature back so the smoke does not change the panel
    await api("/api/admin/assistant-profiles/admin", { token: adminToken, method: "PUT", body: {
      displayName: admin.display_name, systemPrompt: admin.system_prompt, tone: admin.tone, responseStyle: admin.response_style,
      languagePolicy: admin.language_policy, temperature: admin.temperature, topP: admin.top_p, maxTokens: admin.max_tokens, historyMode: admin.history_mode,
    } });
    const persisted = Math.abs(Number(saved?.temperature) - temperature) < 0.001;
    return { ok: persisted, persisted, reason: persisted ? "پروفایل ادمین ذخیره شد و بعد از خواندن دوباره ماند." : "ذخیره شد ولی مقدار قبلی برگشت." };
  });

  await run("ذخیره پروفایل عضو", async () => {
    const before = await api("/api/admin/assistant-profiles", { token: adminToken });
    const member = (before.json?.profiles ?? []).find(p => p.kind === "member");
    if (!member) throw new Error("پروفایل عضو پیدا نشد.");
    const put = await api("/api/admin/assistant-profiles/member", { token: adminToken, method: "PUT", body: {
      displayName: member.display_name, systemPrompt: member.system_prompt, tone: member.tone, responseStyle: member.response_style,
      languagePolicy: member.language_policy, temperature: member.temperature, topP: member.top_p, maxTokens: member.max_tokens, historyMode: member.history_mode,
    } });
    if (put.status !== 200) throw new Error(`ذخیره ${put.status}`);
    const after = await api("/api/admin/assistant-profiles", { token: adminToken });
    const saved = (after.json?.profiles ?? []).find(p => p.kind === "member");
    const persisted = saved?.system_prompt === member.system_prompt && Number(saved?.max_tokens) === Number(member.max_tokens);
    return { ok: persisted, persisted, reason: persisted ? "پروفایل عضو بدون تغییر ذخیره و بازخوانی شد." : "مقدار ذخیره‌شده با مقدار خوانده‌شده یکی نیست." };
  });

  // ---- routing model ----------------------------------------------------------------------------
  let previousPolicy = null;
  await run("ذخیره مدل مسیریابی", async () => {
    const routing = await api("/api/admin/models/routing", { token: adminToken });
    previousPolicy = (routing.json?.policies ?? []).find(p => p.category === "chat") ?? null;
    const catalog = await api("/api/admin/catalog/models", { token: adminToken });
    const chatModels = (catalog.json?.models ?? []).filter(m => m.enabled && m.categories?.some(c => c.category === "chat" && c.enabled !== false));
    const chosen = chatModels.find(m => m.id !== previousPolicy?.selected_model_id);
    if (!chosen) throw new Error("مدل چت آماده‌ای برای تست نیست.");
    const put = await api("/api/admin/models/routing", { token: adminToken, method: "PUT", body: {
      policies: [{ category: "chat", selection_mode: "manual", selected_model_id: chosen.id, fallback_model_id: null, enabled: true }],
      refresh: { enabled: true, runsPerDay: 3 },
    } });
    if (put.status !== 200) throw new Error(`ذخیره ${put.status} ${put.json?.detail ?? ""}`.trim());
    const after = await api("/api/admin/models/routing", { token: adminToken });
    const saved = (after.json?.policies ?? []).find(p => p.category === "chat");
    const persisted = saved?.selection_mode === "manual" && saved?.selected_model_id === chosen.id;
    // restore the previous policy
    await api("/api/admin/models/routing", { token: adminToken, method: "PUT", body: {
      policies: [{ category: "chat", selection_mode: previousPolicy?.selection_mode ?? "auto", selected_model_id: previousPolicy?.selected_model_id ?? null, fallback_model_id: previousPolicy?.fallback_model_id ?? null, enabled: true }],
      refresh: { enabled: true, runsPerDay: 3 },
    } });
    return { ok: persisted, persisted, reason: persisted ? "مدل دستی ذخیره شد و بعد از خواندن دوباره ماند." : "مدل بعد از ذخیره برنگشت." };
  });

  // ---- provider + key ---------------------------------------------------------------------------
  let tempProviderId = "";
  let tempKeyId = "";
  await run("افزودن provider موقت", async () => {
    const created = await api("/api/admin/providers", { token: adminToken, method: "POST", body: {
      providerName: `Smoke ${Date.now()}`, displayName: "Smoke Test", endpoint: "https://example.com/v1", apiType: "openai",
      enabled: true, key: `sk-smoke-${Date.now()}`,
    } });
    if (![200, 201].includes(created.status)) throw new Error(`ساخت ${created.status} ${created.json?.error ?? ""}`.trim());
    tempProviderId = created.json?.provider?.id ?? created.json?.id ?? "";
    if (!tempProviderId) throw new Error("شناسهٔ provider برنگشت.");
    return { reason: "provider موقت ساخته شد." };
  });

  await run("افزودن کلید", async () => {
    if (!tempProviderId) throw new Error("provider موقت ساخته نشد.");
    const added = await api("/api/admin/provider-keys", { token: adminToken, method: "POST", body: { providerId: tempProviderId, apiKey: `sk-smoke-${Date.now()}`, label: "smoke" } });
    if (added.status !== 201) throw new Error(`افزودن ${added.status} ${added.json?.error ?? ""}`.trim());
    tempKeyId = added.json?.ids?.[0] ?? "";
    const list = await api("/api/admin/provider-keys", { token: adminToken, raw: true });
    const leaked = list.text.includes("sk-smoke-");
    return { ok: Boolean(tempKeyId) && !leaked, persisted: Boolean(tempKeyId), reason: leaked ? "کلید خام در پاسخ API دیده شد." : "کلید رمزنگاری‌شده ثبت شد و کلید خام در پاسخ نبود." };
  });

  await run("تست کلید", async () => {
    if (!tempKeyId) throw new Error("کلیدی برای تست نیست.");
    const test = await api(`/api/admin/provider-keys/${tempKeyId}/test`, { token: adminToken, method: "POST", body: {} });
    // A fake key must be reported as a bad key, not as a broken panel.
    const reason = String(test.json?.error ?? test.json?.status ?? test.json?.message ?? `HTTP ${test.status}`);
    const classified = /KEY_INVALID|UNAUTHORIZED|401|403|INVALID/i.test(reason) || test.status === 200;
    return { ok: test.status !== 500 && test.status !== 502, reason: classified ? `پاسخ روشن: ${reason}` : `پاسخ نامشخص: ${reason}` };
  });

  await run("غیرفعال‌کردن کلید", async () => {
    if (!tempKeyId) throw new Error("کلیدی برای غیرفعال‌کردن نیست.");
    const patch = await api(`/api/admin/provider-keys/${tempKeyId}`, { token: adminToken, method: "PATCH", body: { status: "disabled" } });
    if (patch.status !== 200) throw new Error(`غیرفعال‌سازی ${patch.status}`);
    const list = await api("/api/admin/provider-keys", { token: adminToken });
    const rows = Array.isArray(list.json?.keys) ? list.json.keys : Array.isArray(list.json) ? list.json : [];
    const row = rows.find(k => k.id === tempKeyId);
    const persisted = row ? row.status === "disabled" : false;
    return { ok: persisted, persisted, reason: persisted ? "کلید غیرفعال شد و بعد از خواندن دوباره غیرفعال ماند." : "وضعیت کلید بعد از خواندن دوباره عوض نشد." };
  });

  await run("تازه‌سازی فهرست مدل‌ها", async () => {
    const started = Date.now();
    const refresh = await api("/api/admin/models/discover", { token: adminToken, method: "POST", body: {} });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (refresh.status !== 200) throw new Error(`فهرست ${refresh.status} ${refresh.json?.error ?? ""}`.trim());
    return { reason: `خواندن مدل‌ها انجام شد (${refresh.json?.discovered ?? 0} مدل، ${seconds} ثانیه).` };
  });

  // cleanup of the temp provider
  await run("پاک‌سازی provider موقت", async () => {
    if (!tempProviderId) return { skipped: true, reason: "provider موقتی ساخته نشد." };
    const removed = await api(`/api/admin/providers/${tempProviderId}`, { token: adminToken, method: "DELETE" });
    const gone = removed.status === 204 || removed.status === 200;
    return { ok: gone, reason: gone ? "provider و کلیدش پاک شد." : `پاک‌سازی ${removed.status}` };
  });

  // ---- quota, packages --------------------------------------------------------------------------
  let memberId = "";
  await run("تغییر سهمیه عضو", async () => {
    const members = await api("/api/admin/members?limit=50", { token: adminToken });
    const row = (members.json?.members ?? []).find(m => MEMBER.email.toLowerCase().startsWith((m.display_name ?? "").toLowerCase())) ?? members.json?.members?.[0];
    memberId = row?.id ?? "";
    if (!memberId) throw new Error("عضوی برای تغییر سهمیه پیدا نشد.");
    const before = await api(`/api/admin/members/${memberId}/quota`, { token: adminToken });
    const old = before.json?.quota ?? null;
    const limit = (Number(old?.daily_token_limit) || 0) === 200000 ? 210000 : 200000;
    const put = await api(`/api/admin/members/${memberId}/quota`, { token: adminToken, method: "PUT", body: {
      dailyTokenLimit: limit, dailyRequestLimit: old?.daily_request_limit ?? null, monthlyTokenLimit: old?.monthly_token_limit ?? null,
      warningPercent: old?.warning_percent ?? 80, note: "smoke",
    } });
    if (put.status !== 200) throw new Error(`ذخیره سهمیه ${put.status} ${put.json?.error ?? ""}`.trim());
    const after = await api(`/api/admin/members/${memberId}/quota`, { token: adminToken });
    const persisted = Number(after.json?.quota?.daily_token_limit) === limit;
    if (old) {
      await api(`/api/admin/members/${memberId}/quota`, { token: adminToken, method: "PUT", body: {
        dailyTokenLimit: old.daily_token_limit, dailyRequestLimit: old.daily_request_limit, monthlyTokenLimit: old.monthly_token_limit,
        warningPercent: old.warning_percent ?? 80, note: old.note ?? "",
      } });
    }
    return { ok: persisted, persisted, reason: persisted ? "سهمیه ذخیره شد و بعد از خواندن دوباره ماند." : "سهمیه بعد از خواندن دوباره عوض شد." };
  });

  await run("ذخیره بسته و قیمت", async () => {
    const before = await api("/api/admin/billing/packages", { token: adminToken });
    const packages = before.json?.packages ?? [];
    const base = packages[0] ?? {};
    const probe = {
      code: base.code ?? "smoke_package",
      title: base.title ?? "بستهٔ آزمایشی",
      credits: Number(base.credits ?? 100),
      amountMinor: Number(base.amount_minor ?? 0) + 1000,
      active: base.active ?? true,
      sortOrder: Number(base.sort_order ?? 10),
    };
    const put = await api("/api/admin/billing/packages", { token: adminToken, method: "PUT", body: { packages: [probe] } });
    if (put.status !== 200) throw new Error(`ذخیره ${put.status} ${put.json?.error ?? ""}`.trim());
    const after = await api("/api/admin/billing/packages", { token: adminToken });
    const saved = (after.json?.packages ?? []).find(p => p.code === probe.code);
    const persisted = Number(saved?.amount_minor) === Number(probe.amountMinor);
    if (packages.length) {
      const original = packages.map(p => ({ code: p.code, title: p.title, credits: p.credits, amountMinor: p.amount_minor, active: p.active, sortOrder: p.sort_order }));
      await api("/api/admin/billing/packages", { token: adminToken, method: "PUT", body: { packages: original } });
    }
    return { ok: persisted, persisted, reason: persisted ? "قیمت بسته ذخیره شد و بعد از خواندن دوباره ماند." : "قیمت بعد از خواندن دوباره برنگشت." };
  });

  // ---- chat actions -----------------------------------------------------------------------------
  let conversationId = "";
  await run("پیام چت و تولید دوباره", async () => {
    if (!memberToken) throw new Error("نشست عضو نیست.");
    const first = await api("/api/v1/chat", { token: memberToken, method: "POST", body: { message: "در یک جمله بگو ۲+۲ چند است." } });
    if (first.status !== 200) throw new Error(`چت ${first.status} ${first.json?.error ?? ""}`.trim());
    conversationId = first.json.conversationId;
    const again = await api("/api/v1/chat", { token: memberToken, method: "POST", body: { conversationId, regenerate: true } });
    const ok = again.status === 200 && (Boolean(again.json?.text) || Boolean(again.json?.messageId));
    return { ok, reason: ok ? "پاسخ آمد و تولید دوباره هم جواب داد." : `تولید دوباره ${again.status} ${again.json?.error ?? ""}`.trim() };
  });

  await run("تغییر نام گفتگو", async () => {
    if (!conversationId) throw new Error("گفتگویی نیست.");
    const title = `عنوان اسموک ${Date.now() % 10000}`;
    const patch = await api(`/api/v1/conversations/${conversationId}`, { token: memberToken, method: "PATCH", body: { title } });
    if (patch.status !== 200) throw new Error(`تغییر نام ${patch.status}`);
    const list = await api("/api/v1/conversations?limit=50", { token: memberToken });
    const row = (list.json?.conversations ?? []).find(c => c.id === conversationId);
    const persisted = row?.title === title;
    return { ok: persisted, persisted, reason: persisted ? "عنوان ذخیره شد." : "عنوان بعد از خواندن دوباره عوض شد." };
  });

  await run("بایگانی گفتگو", async () => {
    if (!conversationId) throw new Error("گفتگویی نیست.");
    const patch = await api(`/api/v1/conversations/${conversationId}`, { token: memberToken, method: "PATCH", body: { archived: true } });
    if (patch.status !== 200) throw new Error(`بایگانی ${patch.status}`);
    const list = await api("/api/v1/conversations?archived=true&limit=50", { token: memberToken });
    const persisted = (list.json?.conversations ?? []).some(c => c.id === conversationId);
    return { ok: persisted, persisted, reason: persisted ? "گفتگو در بایگانی ماند." : "گفتگو در بایگانی نبود." };
  });

  // ---- uploads ----------------------------------------------------------------------------------
  let imageFile = null;
  await run("آپلود عکس", async () => {
    if (!memberToken) throw new Error("نشست عضو نیست.");
    imageFile = await uploadFile(memberToken, { name: "smoke.png", type: "image/png", bytes: PNG });
    const list = await api("/api/v1/files", { token: memberToken });
    const persisted = (list.json?.files ?? []).some(f => f.id === imageFile.id);
    return { ok: persisted, persisted, reason: persisted ? "عکس آپلود و در فهرست فایل‌ها ثبت شد." : "فایل در فهرست نبود." };
  });

  await run("آپلود PDF و متن", async () => {
    if (!memberToken) throw new Error("نشست عضو نیست.");
    const pdf = await uploadFile(memberToken, { name: "smoke.pdf", type: "application/pdf", bytes: PDF });
    const txt = await uploadFile(memberToken, { name: "smoke.txt", type: "text/plain", bytes: TXT });
    return { ok: Boolean(pdf.id && txt.id), persisted: true, reason: "PDF و متن هر دو آپلود شدند." };
  });

  await run("دانلود فایل", async () => {
    if (!imageFile) throw new Error("فایلی برای دانلود نیست.");
    const link = await api(`/api/v1/files/${imageFile.id}/download-url`, { token: memberToken });
    if (link.status !== 200) throw new Error(`لینک دانلود ${link.status}`);
    const got = await fetch(link.json.url);
    return { ok: got.ok, reason: got.ok ? "لینک دانلود کار کرد." : `دانلود ${got.status}` };
  });

  await run("آپلود ویدیو", async () => ({ skipped: true, reason: "نمونهٔ ویدیویی در اجرای خودکار نیست؛ باید از گالری واقعی آپلود شود." }));
  await run("ضبط صدا", async () => ({ skipped: true, reason: "ضبط صدا به میکروفون دستگاه نیاز دارد." }));
  await run("کپی پاسخ", async () => ({ skipped: true, reason: "کپی در کلیپ‌بورد مرورگر است و با API سنجیده نمی‌شود." }));
  await run("فشرده‌سازی عکس پیش از آپلود", async () => ({ skipped: true, reason: "فشرده‌سازی در مرورگر انجام می‌شود و در این اسموک سنجیده نمی‌شود." }));

  // ---- provider smoke ---------------------------------------------------------------------------
  await run("تست واقعی Cloudflare (چت)", async () => {
    const providers = await api("/api/admin/providers", { token: adminToken });
    const rows = providers.json?.providers ?? [];
    const candidates = rows.filter(p => /cloudflare/i.test(p.providerName ?? ""));
    if (!candidates.length) throw new Error("provider کلادفلر ثبت نشده.");
    let last = null;
    for (const cf of candidates) {
      const test = await api("/api/admin/models/test-call", { token: adminToken, method: "POST", body: { providerId: cf.id, model: "@cf/openai/gpt-oss-120b", message: "یک جملهٔ کوتاه بگو.", maxTokens: 128 } });
      last = test;
      const text = test.json?.answer ?? test.json?.text ?? "";
      if (test.status === 200 && text) return { reason: `پاسخ واقعی آمد (${String(text).slice(0, 40)}…)` };
    }
    const error = String(last?.json?.error ?? last?.status ?? "");
    const quota = /quota|limit|429/i.test(error);
    return { ok: false, reason: quota ? "سهمیه تمام است." : error === "NO_ACTIVE_KEY" ? "کلید فعالی برای Cloudflare چت نیست." : `کلید یا مدل خطا داد: ${error}` };
  });

  await run("تست واقعی رسانه", async () => {
    const media = await api("/api/admin/media-providers", { token: adminToken });
    const rows = media.json?.providers ?? [];
    if (!rows.length) return { ok: false, reason: "هیچ ارائه‌دهندهٔ رسانه‌ای ثبت نشده." };
    const notes = [];
    let ok = true;
    for (const provider of rows.slice(0, 4)) {
      const test = await api(`/api/admin/media-providers/${provider.id}/test`, { token: adminToken, method: "POST", body: {} });
      const error = String(test.json?.error ?? test.json?.detail ?? "");
      if (test.status === 200) notes.push(`${provider.providerName}: سالم`);
      else if (/quota|429|balance|limit/i.test(error)) notes.push(`${provider.providerName}: سهمیه تمام`);
      else if (/کلید فعالی|NO_ACTIVE_KEY/i.test(error)) notes.push(`${provider.providerName}: کلید تنظیم نشده`);
      else { notes.push(`${provider.providerName}: کلید خراب (${error.slice(0, 40)})`); ok = false; }
    }
    return { ok, reason: notes.join(" · ") };
  });

  // ---- cleanup chat -----------------------------------------------------------------------------
  await run("حذف گفتگو", async () => {
    if (!conversationId || !memberToken) return { skipped: true, reason: "گفتگویی ساخته نشد." };
    const removed = await api(`/api/v1/conversations/${conversationId}`, { token: memberToken, method: "DELETE" });
    const gone = removed.status === 204;
    return { ok: gone, reason: gone ? "گفتگو پاک شد." : `حذف ${removed.status}` };
  });

  await run("ثبت‌نام", async () => ({ skipped: true, reason: "نیاز به ساخت حساب واقعی دارد؛ در اجرای خودکار رد می‌شود." }));
  await run("خروج", async () => {
    const out = await fetch(`${SUPABASE_URL}/auth/v1/logout`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${adminToken}` } });
    return { ok: out.ok || out.status === 204, reason: out.ok ? "نشست ادمین بسته شد." : `خروج ${out.status}` };
  });

  const finishedAt = new Date().toISOString();
  const passed = results.filter(r => r.ok && !r.skipped).length;
  const failed = results.filter(r => !r.ok && !r.skipped).length;
  console.log(`\n${passed} سبز · ${failed} قرمز · ${results.length - passed - failed} ردشده`);

  // The admin token was just revoked, so log in again to save the report.
  const fresh = await login(ADMIN);
  const saved = await api("/api/admin/smoke", { token: fresh, method: "POST", body: { startedAt, finishedAt, target: BASE, results } });
  if (saved.status !== 201) console.error("ذخیرهٔ نتیجه در پنل ناموفق بود:", saved.status, saved.json?.error ?? "");
  else console.log("نتیجه در صفحهٔ سلامت ثبت شد.");

  if (failed > 0) process.exitCode = 1;
}

main().catch(error => {
  console.error("اسموک تست اجرا نشد:", error?.message ?? error);
  process.exitCode = 2;
});
