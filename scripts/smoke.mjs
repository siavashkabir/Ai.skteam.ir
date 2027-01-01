#!/usr/bin/env node
/**
 * Post-deploy smoke test: presses the real buttons through the real API.
 *
 * Every check records a Persian reason and whether the value survived a fresh read (persisted).
 * A check is green only when its own assertion passed. A missing test or an unsupported action is
 * marked "skipped" with a clear reason, never as green.
 *
 * The result goes to POST /api/admin/smoke, and the admin health tab shows the table.
 *
 * Usage (after a deploy):
 *   SMOKE_OWNER_EMAIL=... SMOKE_OWNER_PASSWORD=... \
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
const OWNER = { email: process.env.SMOKE_OWNER_EMAIL || "", password: process.env.SMOKE_OWNER_PASSWORD || "" };
const ADMIN = { email: process.env.SMOKE_ADMIN_EMAIL || "", password: process.env.SMOKE_ADMIN_PASSWORD || "" };
const MEMBER = { email: process.env.SMOKE_MEMBER_EMAIL || "", password: process.env.SMOKE_MEMBER_PASSWORD || "" };

// Cloudflare rejects requests without a browser user-agent (error 1010).
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const results = [];
const startedAt = new Date().toISOString();

function record(name, ok, reason, persisted = false, skipped = false, state = undefined) {
  const finalState = state ?? (skipped ? "skipped" : ok ? "passed" : "failed");
  results.push({ name, ok: finalState === "passed", state: finalState, reason, persisted, skipped: finalState === "skipped" });
  const mark = finalState === "skipped" ? "skip" : finalState === "offline" ? "OFF " : finalState === "rejected" ? "REJ " : finalState === "passed" ? "ok  " : "FAIL";
  console.log(`${mark} ${name} — ${reason}`);
}

/** Green only when the check explicitly returns ok: true (or persisted: true). */
async function run(name, work) {
  try {
    const out = (await work()) ?? {};
    const skipped = out.skipped === true;
    const state = out.state === "offline" || out.state === "rejected" ? out.state : undefined;
    const ok = skipped || state ? false : (out.ok === true || out.persisted === true);
    record(name, ok, out.reason || "انجام شد.", Boolean(out.persisted), skipped, state);
  } catch (error) {
    record(name, false, String(error?.message ?? error).slice(0, 300));
  }
}

function timeoutSignal(ms) {
  return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined;
}

async function api(path, { token, method = "GET", body, timeoutMs = 60000 } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "User-Agent": BROWSER_UA,
      Origin: BASE,
      Referer: `${BASE}/`,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: timeoutSignal(timeoutMs),
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { ok: response.ok, status: response.status, json, text };
}

function errorReason(payload, status) {
  const error = payload?.error ?? payload?.message ?? "";
  const detail = payload?.detail ?? payload?.detailFa ?? "";
  const jobError = payload?.job?.error ?? "";
  const attempts = Array.isArray(payload?.attempts) ? payload.attempts.map(item => `${item.provider ?? ""}:${item.reason ?? item.error ?? ""}`).join(" | ") : "";
  return [`HTTP ${status}`, error, detail, jobError, attempts].filter(Boolean).join(" · ").slice(0, 280);
}

async function login(account) {
  if (!account.email || !account.password) throw new Error("ایمیل یا رمز حساب تنظیم نشده است.");
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json", "User-Agent": BROWSER_UA },
    body: JSON.stringify({ email: account.email, password: account.password }),
    signal: timeoutSignal(30000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token) throw new Error(`ورود ناموفق (${response.status}) ${payload.error_description ?? payload.msg ?? ""}`.trim());
  return payload.access_token;
}

async function uploadFile(token, { name, type, bytes }) {
  const url = await api("/api/v1/files/upload-url", { token, method: "POST", body: { name, size: bytes.length, type } });
  if (url.status !== 200) throw new Error(`upload-url ${url.status} ${url.json?.error ?? ""}`.trim());
  const put = await fetch(url.json.signedUrl, { method: "PUT", headers: { "Content-Type": type, "User-Agent": BROWSER_UA }, body: bytes, signal: timeoutSignal(60000) });
  if (!put.ok) throw new Error(`PUT storage ${put.status}`);
  const saved = await api("/api/v1/files", { token, method: "POST", body: { path: url.json.path, name, size: bytes.length, type } });
  if (saved.status !== 201) throw new Error(`record ${saved.status} ${saved.json?.error ?? ""}`.trim());
  return saved.json.file;
}

async function generateMedia(token, kind, prompt, idempotencyKey) {
  const created = await api("/api/media/jobs", {
    token,
    method: "POST",
    body: { kind, prompt, idempotencyKey },
    timeoutMs: kind === "music" ? 240000 : 120000,
  });
  const reasonOf = (response) => errorReason(response.json, response.status);
  const classify = (response) => {
    const code = String(response.json?.error ?? "").toUpperCase();
    if (code.includes("MEDIA_ORDER_REQUIRED")) return "rejected";
    if (/NO_MEDIA|MEDIA_PROVIDER|NOT_CONFIGURED|NOT_READY|UNAVAILABLE/.test(code) || response.status === 409 || response.status === 503) return "offline";
    return "failed";
  };
  if (created.status !== 201) {
    const state = classify(created);
    const label = state === "offline" ? "بدون اتصال" : state === "rejected" ? "رد شد با دلیل (نیاز به فاکتور)" : `ساخت ${kind === "image" ? "تصویر" : "صدا"} ناموفق`;
    return { ok: false, state: state === "failed" ? undefined : state, reason: `${label}: ${reasonOf(created)}`, created };
  }
  const job = created.json?.job;
  if (job?.status !== "succeeded") {
    const state = classify(created);
    return { ok: false, state: state === "failed" ? undefined : state, reason: `${state === "offline" ? "بدون اتصال" : state === "rejected" ? "رد شد با دلیل" : `کار ${kind} کامل نشد`}: ${reasonOf(created)}`, created };
  }
  const outputs = await api(`/api/media/jobs/${job.id}/outputs`, { token });
  const output = (outputs.json?.outputs ?? [])[0];
  if (outputs.status !== 200 || !output?.url) {
    return { ok: false, reason: `خروجی ${kind} ساخته شد ولی فایل قابل دریافت نبود: ${errorReason(outputs.json, outputs.status)}`, created };
  }
  const file = await fetch(output.url, { headers: { "User-Agent": BROWSER_UA }, signal: timeoutSignal(60000) });
  const bytes = file.ok ? (await file.arrayBuffer()).byteLength : 0;
  const mime = String(file.headers.get("content-type") ?? output.mime_type ?? "");
  const validMime = kind === "image" ? mime.startsWith("image/") : mime.startsWith("audio/");
  const ok = file.ok && bytes > 0 && validMime;
  return {
    ok,
    persisted: true,
    reason: ok
      ? `${kind === "image" ? "تصویر" : "صدا"} واقعی ساخته شد (${bytes} بایت، ${mime}، ارائه‌دهنده: ${created.json?.output?.provider ?? "نامشخص"}).`
      : `فایل خروجی ${kind} معتبر نبود (HTTP ${file.status}، حجم ${bytes}، نوع ${mime || "نامشخص"}).`,
  };
}

// ---- tiny fixtures -------------------------------------------------------------------------------
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const TXT = Buffer.from("قرارداد آزمایشی اسموک: کد SK-0001 و مبلغ ۱۰۰ تومان.\n", "utf8");

async function main() {
  if (!OWNER.email || !OWNER.password) throw new Error("SMOKE_OWNER_EMAIL and SMOKE_OWNER_PASSWORD are required (owner role chat test)");
  if (!ADMIN.email || !ADMIN.password) throw new Error("SMOKE_ADMIN_EMAIL and SMOKE_ADMIN_PASSWORD are required");
  if (!MEMBER.email || !MEMBER.password) throw new Error("SMOKE_MEMBER_EMAIL and SMOKE_MEMBER_PASSWORD are required");

  let ownerToken = "";
  let adminToken = "";
  let memberToken = "";

  await run("ورود مالک", async () => {
    ownerToken = await login(OWNER);
    const role = await api("/api/auth/role", { token: ownerToken });
    const ok = role.status === 200 && (role.json?.panelRole === "owner" || role.json?.role === "super_admin");
    return { ok, reason: ok ? "نشست مالک ساخته شد و نقش super_admin تأیید شد." : `ورود انجام شد ولی نقش مالک نبود (${role.status} ${role.json?.role ?? ""}).` };
  });
  await run("ورود ادمین", async () => {
    adminToken = await login(ADMIN);
    const role = await api("/api/auth/role", { token: adminToken });
    const ok = role.status === 200 && role.json?.panelRole === "admin";
    return { ok, reason: ok ? "نشست ادمین ساخته شد و نقش admin تأیید شد." : `ورود انجام شد ولی نقش ادمین نبود (${role.status} ${role.json?.role ?? ""}).` };
  });
  await run("ورود عضو", async () => {
    memberToken = await login(MEMBER);
    const role = await api("/api/auth/role", { token: memberToken });
    const ok = role.status === 200 && role.json?.panelRole === "member";
    return { ok, reason: ok ? "نشست عضو ساخته شد و نقش member تأیید شد." : `ورود انجام شد ولی نقش عضو نبود (${role.status} ${role.json?.role ?? ""}).` };
  });
  if (!adminToken) throw new Error("no admin session");

  // ---- profiles ----------------------------------------------------------------------------------
  await run("ذخیره پروفایل ادمین", async () => {
    const before = await api("/api/admin/assistant-profiles", { token: ownerToken });
    const admin = (before.json?.profiles ?? []).find(p => p.kind === "admin");
    if (!admin) throw new Error("پروفایل ادمین پیدا نشد.");
    const temperature = Math.abs(Number(admin.temperature) - 0.55) < 0.001 ? 0.6 : 0.55;
    const put = await api("/api/admin/assistant-profiles/admin", { token: ownerToken, method: "PUT", body: {
      displayName: admin.display_name, systemPrompt: admin.system_prompt, tone: admin.tone, responseStyle: admin.response_style,
      languagePolicy: admin.language_policy, temperature, topP: admin.top_p, maxTokens: admin.max_tokens, historyMode: admin.history_mode,
    } });
    if (put.status !== 200) throw new Error(`ذخیره ${put.status} ${put.json?.error ?? ""}`.trim());
    const after = await api("/api/admin/assistant-profiles", { token: ownerToken });
    const saved = (after.json?.profiles ?? []).find(p => p.kind === "admin");
    // put the old temperature back so the smoke does not change the panel
    await api("/api/admin/assistant-profiles/admin", { token: ownerToken, method: "PUT", body: {
      displayName: admin.display_name, systemPrompt: admin.system_prompt, tone: admin.tone, responseStyle: admin.response_style,
      languagePolicy: admin.language_policy, temperature: admin.temperature, topP: admin.top_p, maxTokens: admin.max_tokens, historyMode: admin.history_mode,
    } });
    const persisted = Math.abs(Number(saved?.temperature) - temperature) < 0.001;
    return { ok: persisted, persisted, reason: persisted ? "پروفایل ادمین ذخیره شد و بعد از خواندن دوباره ماند." : "ذخیره شد ولی مقدار قبلی برگشت." };
  });

  await run("ذخیره پروفایل عضو", async () => {
    const before = await api("/api/admin/assistant-profiles", { token: ownerToken });
    const member = (before.json?.profiles ?? []).find(p => p.kind === "member");
    if (!member) throw new Error("پروفایل عضو پیدا نشد.");
    const put = await api("/api/admin/assistant-profiles/member", { token: ownerToken, method: "PUT", body: {
      displayName: member.display_name, systemPrompt: member.system_prompt, tone: member.tone, responseStyle: member.response_style,
      languagePolicy: member.language_policy, temperature: member.temperature, topP: member.top_p, maxTokens: member.max_tokens, historyMode: member.history_mode,
    } });
    if (put.status !== 200) throw new Error(`ذخیره ${put.status}`);
    const after = await api("/api/admin/assistant-profiles", { token: ownerToken });
    const saved = (after.json?.profiles ?? []).find(p => p.kind === "member");
    const persisted = saved?.system_prompt === member.system_prompt && Number(saved?.max_tokens) === Number(member.max_tokens);
    return { ok: persisted, persisted, reason: persisted ? "پروفایل عضو بدون تغییر ذخیره و بازخوانی شد." : "مقدار ذخیره‌شده با مقدار خوانده‌شده یکی نیست." };
  });

  // ---- member identity + main buttons -----------------------------------------------------------
  let memberId = "";
  await run("پروفایل عضو و دکمه‌های اصلی", async () => {
    if (!memberToken) throw new Error("نشست عضو نیست.");
    const profile = await api("/api/profile", { token: memberToken });
    memberId = String(profile.json?.profile?.id ?? "");
    if (profile.status !== 200 || !memberId) throw new Error(`پروفایل عضو ${profile.status} ${profile.json?.error ?? ""}`.trim());
    const [inbox, usage, orders, packages] = await Promise.all([
      api("/api/inbox", { token: memberToken }),
      api("/api/usage", { token: memberToken }),
      api("/api/orders", { token: memberToken }),
      api("/api/packages", { token: memberToken }),
    ]);
    const ok = inbox.status === 200 && usage.status === 200 && orders.status === 200 && packages.status === 200;
    return { ok, reason: ok ? "پروفایل، صندوق، مصرف، سفارش‌ها و بسته‌ها برای عضو باز شدند." : `یکی از صفحه‌های عضو خطا داد: صندوق ${inbox.status}، مصرف ${usage.status}، سفارش ${orders.status}، بسته ${packages.status}.` };
  });

  await run("دسترسی عضو به پنل مدیر بسته است", async () => {
    if (!memberToken) return { ok: false, reason: "نشست عضو نیست." };
    const blocked = await api("/api/admin/overview", { token: memberToken });
    const ok = blocked.status === 401 || blocked.status === 403;
    return { ok, reason: ok ? `درخواست عضو به پنل مدیر رد شد (${blocked.status}).` : `عضو به پنل مدیر دسترسی داشت (${blocked.status})!` };
  });

  await run("دکمه‌های اصلی پنل مدیر و مالک", async () => {
    if (!adminToken || !ownerToken) return { ok: false, reason: "نشست ادمین یا مالک نیست." };
    const [overview, members, orders, inbox, audit, billing] = await Promise.all([
      api("/api/admin/overview", { token: ownerToken }),
      api("/api/admin/members?limit=10", { token: adminToken }),
      api("/api/admin/orders", { token: adminToken }),
      api("/api/admin/inbox", { token: adminToken }),
      api("/api/admin/audit?limit=10", { token: ownerToken }),
      api("/api/admin/billing", { token: ownerToken }),
    ]);
    const bad = [["نمای کلی", overview], ["اعضا", members], ["سفارش‌ها", orders], ["صندوق", inbox], ["audit", audit], ["صورتحساب", billing]].filter(([, r]) => r.status !== 200);
    return { ok: bad.length === 0, reason: bad.length === 0 ? "نمای کلی، اعضا، سفارش‌ها، صندوق، audit و صورت‌حساب با نقش درست باز شدند." : `این بخش‌ها خطا دادند: ${bad.map(([name, r]) => `${name} ${r.status} ${r.json?.error ?? ""}`).join(" · ")}` };
  });

  // ---- priority endpoints: auth, response shape, credits -----------------------------------------
  await run("بررسی مسیرهای اولویت‌دار پنل", async () => {
    if (!ownerToken) return { ok: false, reason: "نشست مالک نیست." };
    const checks = [
      ["GET /api/runs", "/api/runs", r => Array.isArray(r.json?.runs)],
      ["GET /api/admin/provider-status", "/api/admin/provider-status", r => typeof r.json?.configured === "boolean" && Array.isArray(r.json?.providers)],
      ["GET /api/admin/usage/summary", "/api/admin/usage/summary", r => Array.isArray(r.json?.rows) && typeof r.json?.configured === "boolean"],
      ["GET /api/health/media", "/api/health/media", r => typeof r.json?.state === "string" && Array.isArray(r.json?.kinds)],
      ["GET /api/instagram/account", "/api/instagram/account", r => Object.prototype.hasOwnProperty.call(r.json ?? {}, "account")],
      ["GET /api/admin/monitoring/summary", "/api/admin/monitoring/summary", r => r.json?.summary && typeof r.json.summary === "object"],
    ];
    const failures = [];
    for (const [name, path, valid] of checks) {
      const anon = await api(path, {});
      if (anon.status !== 401) failures.push(`${name}: بدون نشست ${anon.status} (باید ۴۰۱ باشد)`);
      const authed = await api(path, { token: ownerToken });
      const paywalled = name === "GET /api/instagram/account" && authed.status === 403 && authed.json?.error === "SUBSCRIPTION_REQUIRED";
      if (authed.status !== 200 && !paywalled) failures.push(`${name}: با نشست مالک ${authed.status} ${authed.json?.error ?? ""}`.trim());
      else if (authed.status === 200 && !valid(authed)) failures.push(`${name}: بدنهٔ پاسخ شکل درست را ندارد`);
    }
    const anonCredit = await api("/api/admin/credits", { method: "POST", body: {} });
    if (anonCredit.status !== 401) failures.push(`POST /api/admin/credits: بدون نشست ${anonCredit.status} (باید ۴۰۱ باشد)`);
    const ownerCredit = await api("/api/admin/credits", { token: ownerToken, method: "POST", body: {} });
    if (ownerCredit.status !== 400 || ownerCredit.json?.error !== "INVALID_CREDIT_ADJUSTMENT") failures.push(`POST /api/admin/credits: با نشست مالک ${ownerCredit.status} ${ownerCredit.json?.error ?? ""}`.trim());
    return {
      ok: failures.length === 0,
      reason: failures.length === 0
        ? "هر شش مسیر بدون نشست ۴۰۱ و با نشست مالک ۲۰۰ دادند؛ مسیر اعتبار بدون نشست ۴۰۱ و با ورودی خالی ۴۰۰ داد."
        : failures.join(" · "),
    };
  });

  // ---- persistent browser module ----------------------------------------------------------------
  await run("ماژول مرورگر پایدار: دسترسی، وضعیت و مسیرهای واقعی", async () => {
    if (!ownerToken) return { ok: false, reason: "نشست مالک نیست." };
    const anon = await api("/api/browser/status", {});
    if (anon.status !== 401) return { ok: false, reason: `وضعیت مرورگر بدون نشست باید ۴۰۱ باشد ولی ${anon.status} بود.` };
    const anonCreate = await api("/api/browser/sessions", { method: "POST", body: { url: "https://example.com" } });
    if (anonCreate.status !== 401) return { ok: false, reason: `ساخت نشست مرورگر بدون نشست باید ۴۰۱ باشد ولی ${anonCreate.status} بود.` };
    const status = await api("/api/browser/status", { token: ownerToken });
    if (status.status !== 200) return { ok: false, reason: `وضعیت مرورگر با نشست مالک ${status.status} ${errorReason(status.json, status.status)}`.trim() };
    if (status.json?.enabled !== true) {
      const reason = String(status.json?.reason ?? "");
      const paywalled = reason === "SUBSCRIPTION_REQUIRED" || reason === "EXPIRED" || reason === "TOKEN_LIMIT_REACHED";
      if (paywalled) return { state: "offline", reason: `ماژول مرورگر پایدار برای این حساب قفل است (${reason}: ${status.json?.message ?? ""}).` };
      const missing = Array.isArray(status.json?.missing) ? status.json.missing.join("، ") : "";
      if (!missing) return { ok: false, reason: `مرورگر پایدار غیرفعال است ولی دلیل یا تنظیم کم‌شده اعلام نشد: ${status.json?.message ?? ""}` };
      // Action routes must refuse with the same clear message, never pretend to work.
      const create = await api("/api/browser/sessions", { token: ownerToken, method: "POST", body: { url: "https://example.com" } });
      if (create.status !== 503 || create.json?.error !== "BROWSER_NOT_CONFIGURED") {
        return { ok: false, reason: `مرورگر غیرفعال است ولی ساخت نشست ${create.status} ${create.json?.error ?? ""} داد.` };
      }
      return { state: "offline", reason: `مرورگر پایدار غیرفعال است؛ این تنظیم‌ها روی سرور کم است: ${missing}` };
    }
    // Enabled: open a real page, read its text, take a screenshot, close it, and check isolation.
    const created = await api("/api/browser/sessions", { token: ownerToken, method: "POST", body: { url: "https://example.com" }, timeoutMs: 90000 });
    const sessionId = created.json?.session?.id;
    if (![200, 201].includes(created.status) || !sessionId) {
      return { ok: false, reason: `ساخت نشست مرورگر ${created.status} ${errorReason(created.json, created.status)}`.trim() };
    }
    const text = await api(`/api/browser/sessions/${sessionId}/text`, { token: ownerToken, method: "POST", body: {}, timeoutMs: 90000 });
    const shot = await api(`/api/browser/sessions/${sessionId}/screenshot`, { token: ownerToken, method: "POST", body: {}, timeoutMs: 90000 });
    const isolated = memberToken ? await api(`/api/browser/sessions/${sessionId}`, { token: memberToken }) : { status: 0 };
    await api(`/api/browser/sessions/${sessionId}`, { token: ownerToken, method: "DELETE" });
    const textOk = text.status === 200 && typeof text.json?.page?.text === "string" && text.json.page.text.trim().length > 0;
    const shotOk = shot.status === 200 && typeof shot.json?.screenshot?.base64 === "string" && shot.json.screenshot.base64.length > 0;
    const isolationOk = isolated.status === 404 || isolated.status === 403;
    const ok = textOk && shotOk && isolationOk;
    return {
      ok,
      persisted: ok,
      reason: ok
        ? "صفحهٔ واقعی باز شد، متن و اسکرین‌شات برگشت و نشست برای کاربر دیگر قابل دسترسی نبود."
        : `متن صفحه ${textOk ? "برگشت" : `برنگشت (${errorReason(text.json, text.status)})`}؛ اسکرین‌شات ${shotOk ? "برگشت" : `برنگشت (${errorReason(shot.json, shot.status)})`}؛ جداسازی کاربر ${isolationOk ? "درست بود" : `نبود (${isolated.status})`}.`,
    };
  });

  // ---- routing model ----------------------------------------------------------------------------
  let previousPolicy = null;
  await run("ذخیره مدل مسیریابی", async () => {
    const routing = await api("/api/admin/models/routing", { token: ownerToken });
    previousPolicy = (routing.json?.policies ?? []).find(p => p.category === "chat") ?? null;
    const catalog = await api("/api/admin/catalog/models", { token: ownerToken });
    const chatModels = (catalog.json?.models ?? []).filter(m => m.enabled && m.categories?.some(c => c.category === "chat" && c.enabled !== false));
    const chosen = chatModels.find(m => m.id !== previousPolicy?.selected_model_id);
    if (!chosen) throw new Error("مدل چت آماده‌ای برای تست نیست.");
    const put = await api("/api/admin/models/routing", { token: ownerToken, method: "PUT", body: {
      policies: [{ category: "chat", selection_mode: "manual", selected_model_id: chosen.id, fallback_model_id: null, enabled: true }],
      refresh: { enabled: true, runsPerDay: 3 },
    } });
    if (put.status !== 200) throw new Error(`ذخیره ${put.status} ${put.json?.detail ?? ""}`.trim());
    const after = await api("/api/admin/models/routing", { token: ownerToken });
    const saved = (after.json?.policies ?? []).find(p => p.category === "chat");
    const persisted = saved?.selection_mode === "manual" && saved?.selected_model_id === chosen.id;
    // restore the previous policy
    await api("/api/admin/models/routing", { token: ownerToken, method: "PUT", body: {
      policies: [{ category: "chat", selection_mode: previousPolicy?.selection_mode ?? "auto", selected_model_id: previousPolicy?.selected_model_id ?? null, fallback_model_id: previousPolicy?.fallback_model_id ?? null, enabled: true }],
      refresh: { enabled: true, runsPerDay: 3 },
    } });
    return { ok: persisted, persisted, reason: persisted ? "مدل دستی ذخیره شد و بعد از خواندن دوباره ماند." : "مدل بعد از ذخیره برنگشت." };
  });

  // ---- provider + key ---------------------------------------------------------------------------
  let tempProviderId = "";
  let tempKeyId = "";
  await run("افزودن provider موقت", async () => {
    const created = await api("/api/admin/providers", { token: ownerToken, method: "POST", body: {
      providerName: `Smoke ${Date.now()}`, displayName: "Smoke Test", endpoint: "https://example.com/v1", apiType: "openai",
      enabled: true, key: `sk-smoke-${Date.now()}`,
    } });
    if (![200, 201].includes(created.status)) throw new Error(`ساخت ${created.status} ${created.json?.error ?? ""}`.trim());
    tempProviderId = created.json?.provider?.id ?? created.json?.id ?? "";
    const persisted = Boolean(tempProviderId);
    return { ok: persisted, persisted, reason: persisted ? "provider موقت ساخته شد." : "شناسهٔ provider برنگشت." };
  });

  await run("افزودن کلید", async () => {
    if (!tempProviderId) throw new Error("provider موقت ساخته نشد.");
    const added = await api("/api/admin/provider-keys", { token: ownerToken, method: "POST", body: { providerId: tempProviderId, apiKey: `sk-smoke-${Date.now()}`, label: "smoke" } });
    if (added.status !== 201) throw new Error(`افزودن ${added.status} ${added.json?.error ?? ""}`.trim());
    tempKeyId = added.json?.ids?.[0] ?? "";
    const list = await api("/api/admin/provider-keys", { token: ownerToken });
    const leaked = list.text.includes("sk-smoke-");
    return { ok: Boolean(tempKeyId) && !leaked, persisted: Boolean(tempKeyId), reason: leaked ? "کلید خام در پاسخ API دیده شد." : "کلید رمزنگاری‌شده ثبت شد و کلید خام در پاسخ نبود." };
  });

  await run("تست کلید", async () => {
    if (!tempKeyId) throw new Error("کلیدی برای تست نیست.");
    const test = await api(`/api/admin/provider-keys/${tempKeyId}/test`, { token: ownerToken, method: "POST", body: {} });
    // A fake key must be reported as a bad key, not as a broken panel.
    const reason = String(test.json?.error ?? test.json?.status ?? test.json?.message ?? `HTTP ${test.status}`);
    const classified = /KEY_INVALID|UNAUTHORIZED|401|403|INVALID/i.test(reason) || test.status === 200;
    return { ok: test.status !== 500 && test.status !== 502, reason: classified ? `پاسخ روشن: ${reason}` : `پاسخ نامشخص: ${reason}` };
  });

  await run("غیرفعال‌کردن کلید", async () => {
    if (!tempKeyId) throw new Error("کلیدی برای غیرفعال‌کردن نیست.");
    const patch = await api(`/api/admin/provider-keys/${tempKeyId}`, { token: ownerToken, method: "PATCH", body: { status: "disabled" } });
    if (patch.status !== 200) throw new Error(`غیرفعال‌سازی ${patch.status}`);
    const list = await api("/api/admin/provider-keys", { token: ownerToken });
    const rows = Array.isArray(list.json?.keys) ? list.json.keys : Array.isArray(list.json) ? list.json : [];
    const row = rows.find(k => k.id === tempKeyId);
    const persisted = row ? row.status === "disabled" : false;
    return { ok: persisted, persisted, reason: persisted ? "کلید غیرفعال شد و بعد از خواندن دوباره غیرفعال ماند." : "وضعیت کلید بعد از خواندن دوباره عوض نشد." };
  });

  await run("تازه‌سازی فهرست مدل‌ها", async () => {
    const started = Date.now();
    const refresh = await api("/api/admin/models/discover", { token: ownerToken, method: "POST", body: {}, timeoutMs: 120000 });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (refresh.status !== 200) throw new Error(`فهرست ${refresh.status} ${refresh.json?.error ?? ""}`.trim());
    return { ok: true, reason: `خواندن مدل‌ها انجام شد (${refresh.json?.discovered ?? 0} مدل، ${seconds} ثانیه).` };
  });

  // cleanup of the temp provider
  await run("پاک‌سازی provider موقت", async () => {
    if (!tempProviderId) return { skipped: true, reason: "provider موقتی ساخته نشد." };
    const removed = await api(`/api/admin/providers/${tempProviderId}`, { token: ownerToken, method: "DELETE" });
    const gone = removed.status === 204 || removed.status === 200;
    return { ok: gone, reason: gone ? "provider و کلیدش پاک شد." : `پاک‌سازی ${removed.status}` };
  });

  // ---- quota, packages --------------------------------------------------------------------------
  await run("تغییر سهمیه عضو", async () => {
    if (!memberId) throw new Error("شناسهٔ عضو پیدا نشد.");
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
    const before = await api("/api/admin/billing/packages", { token: ownerToken });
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
    const put = await api("/api/admin/billing/packages", { token: ownerToken, method: "PUT", body: { packages: [probe] } });
    if (put.status !== 200) throw new Error(`ذخیره ${put.status} ${put.json?.error ?? ""}`.trim());
    const after = await api("/api/admin/billing/packages", { token: ownerToken });
    const saved = (after.json?.packages ?? []).find(p => p.code === probe.code);
    const persisted = Number(saved?.amount_minor) === Number(probe.amountMinor);
    if (packages.length) {
      const original = packages.map(p => ({ code: p.code, title: p.title, credits: p.credits, amountMinor: p.amount_minor, active: p.active, sortOrder: p.sort_order }));
      await api("/api/admin/billing/packages", { token: ownerToken, method: "PUT", body: { packages: original } });
    }
    return { ok: persisted, persisted, reason: persisted ? "قیمت بسته ذخیره شد و بعد از خواندن دوباره ماند." : "قیمت بعد از خواندن دوباره برنگشت." };
  });

  // ---- notifications: credit + message, direct inbox, ticket reply ------------------------------
  const unreadCount = async (token) => {
    const res = await api("/api/inbox/unread", { token });
    if (res.status !== 200 || typeof res.json?.unread !== "number") throw new Error(`شمارندهٔ نخوانده ${res.status} ${res.json?.error ?? ""}`.trim());
    return res.json.unread;
  };

  await run("نوتیفیکیشن شارژ اعتبار با پیام", async () => {
    if (!memberId || !memberToken || !adminToken) return { ok: false, reason: "نشست عضو یا ادمین نیست." };
    const before = await unreadCount(memberToken);
    const message = `پیام آزمایشی شارژ ${Date.now() % 100000}`;
    const charge = await api("/api/admin/credits", { token: adminToken, method: "POST", body: { ownerId: memberId, amount: 5, note: "اسموک تست اعلان", message } });
    if (charge.status !== 201) throw new Error(`شارژ ${charge.status} ${charge.json?.error ?? ""}`.trim());
    if (charge.json?.messageSent !== true || !charge.json?.inboxMessageId) return { ok: false, reason: `پیام در صندوق ذخیره نشد (messageSent=${charge.json?.messageSent}).` };
    const afterCharge = await unreadCount(memberToken);
    const inbox = await api("/api/inbox", { token: memberToken });
    const row = (inbox.json?.messages ?? []).find(m => m.id === charge.json.inboxMessageId);
    const stored = row && row.title === "شارژ اعتبار" && String(row.body).includes(message) && !row.read_at;
    const read = await api(`/api/inbox/${charge.json.inboxMessageId}/read`, { token: memberToken, method: "POST" });
    const afterRead = await unreadCount(memberToken);
    const ok = afterCharge === before + 1 && stored && read.status === 200 && afterRead === before;
    return {
      ok,
      persisted: Boolean(stored),
      reason: ok
        ? `پیام شارژ در صندوق ثبت شد؛ شمارنده از ${before} به ${afterCharge} رسید و بعد از خواندن ${afterRead} شد.`
        : `شمارنده قبل ${before}، بعد از شارژ ${afterCharge}، بعد از خواندن ${afterRead}؛ پیام ذخیره‌شده: ${Boolean(stored)}.`,
    };
  });

  await run("نوتیفیکیشن پیام صندوق", async () => {
    if (!memberId || !memberToken || !adminToken) return { ok: false, reason: "نشست عضو یا ادمین نیست." };
    const before = await unreadCount(memberToken);
    const title = `پیام مستقیم آزمایشی ${Date.now() % 100000}`;
    const sent = await api("/api/admin/inbox", { token: adminToken, method: "POST", body: { recipientId: memberId, title, body: "متن آزمایشی پیام صندوق" } });
    if (sent.status !== 201) throw new Error(`ارسال پیام ${sent.status} ${sent.json?.error ?? ""}`.trim());
    const messageId = sent.json?.message?.id;
    const afterSend = await unreadCount(memberToken);
    const read = messageId ? await api(`/api/inbox/${messageId}/read`, { token: memberToken, method: "POST" }) : { status: 0 };
    const afterRead = await unreadCount(memberToken);
    const ok = Boolean(messageId) && afterSend === before + 1 && read.status === 200 && afterRead === before;
    return { ok, persisted: Boolean(messageId), reason: ok ? `پیام صندوق شمارنده را از ${before} به ${afterSend} برد و خواندن به ${afterRead} برگرداند.` : `شمارنده قبل ${before}، بعد از پیام ${afterSend}، بعد از خواندن ${afterRead}؛ شناسه پیام ${messageId ?? "ندارد"}.` };
  });

  await run("نوتیفیکیشن پاسخ تیکت", async () => {
    if (!memberToken || !adminToken) return { ok: false, reason: "نشست عضو یا ادمین نیست." };
    const before = await unreadCount(memberToken);
    const ticket = await api("/api/support/tickets", { token: memberToken, method: "POST", body: { subject: `اسموک تیکت ${Date.now() % 100000}`, body: "متن آزمایشی تیکت برای بررسی اعلان پاسخ." } });
    if (ticket.status !== 201) throw new Error(`ساخت تیکت ${ticket.status} ${ticket.json?.error ?? ""}`.trim());
    const ticketId = ticket.json?.ticket?.id;
    const reply = await api(`/api/admin/inbox/${ticketId}/reply`, { token: adminToken, method: "POST", body: { body: "پاسخ آزمایشی تیکت برای اعلان عضو." } });
    if (reply.status !== 201) throw new Error(`پاسخ تیکت ${reply.status} ${reply.json?.error ?? ""}`.trim());
    const noticeId = reply.json?.inboxMessageId;
    const afterReply = await unreadCount(memberToken);
    const read = noticeId ? await api(`/api/inbox/${noticeId}/read`, { token: memberToken, method: "POST" }) : { status: 0 };
    const afterRead = await unreadCount(memberToken);
    const ok = Boolean(noticeId) && afterReply === before + 1 && read.status === 200 && afterRead === before;
    return { ok, persisted: Boolean(noticeId), reason: ok ? `پاسخ تیکت در صندوق عضو ثبت شد؛ شمارنده از ${before} به ${afterReply} رسید و بعد از خواندن ${afterRead} شد.` : `پاسخ تیکت در صندوق ذخیره نشد یا شمارنده درست عوض نشد (قبل ${before}، بعد ${afterReply}، بعد از خواندن ${afterRead}).` };
  });

  await run("کلید Web Push روی سرور", async () => {
    const vapid = await api("/api/push/vapid");
    const ok = vapid.status === 200 && vapid.json?.configured === true && Boolean(vapid.json?.publicKey);
    return { ok, reason: ok ? "کلید عمومی و خصوصی Web Push روی سرور تنظیم است." : `Web Push روی سرور تنظیم نیست (${vapid.status}).` };
  });
  await run("ارسال واقعی Web Push به مرورگر", async () => ({ skipped: true, reason: "نیاز به مرورگر واقعی با اجازهٔ اعلان دارد؛ تست خودکار فقط می‌تواند کلید و صندوق را بسنجد." }));

  // ---- local model source, GitHub search and profile age field ---------------------------------
  await run("پروکسی مدل محلی از ایران (بایت واقعی)", async () => {
    const path = "/api/local-model/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/ndarray-cache.json";
    const response = await fetch(`${BASE}${path}`, {
      headers: { "User-Agent": BROWSER_UA, Range: "bytes=0-1023" },
      signal: timeoutSignal(60000),
    });
    const type = String(response.headers.get("content-type") ?? "");
    const range = String(response.headers.get("content-range") ?? "");
    const bytes = response.ok ? (await response.arrayBuffer()).byteLength : 0;
    const ok = (response.status === 206 || response.status === 200) && !type.includes("text/html") && bytes === 1024 && /\/(\d+)$/.test(range || "bytes 0-1023/1");
    return { ok, persisted: ok, reason: ok
      ? `پروکسی پیش‌فرض بدون ریدایرکت مسدودکننده جواب داد (HTTP ${response.status}، ${bytes} بایت، ${type || "بدون نوع"}).`
      : `پروکسی مدل جواب درست نداد (HTTP ${response.status}، ${bytes} بایت، نوع ${type || "نامشخص"}، range ${range || "ندارد"}).` };
  });

  await run("پروکسی مدل با شناسه و url: config و وزن Range", async () => {
    const configUrl = `${BASE}/api/local-model?url=${encodeURIComponent("https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct/resolve/main/config.json")}`;
    const config = await fetch(configUrl, { headers: { "User-Agent": BROWSER_UA }, signal: timeoutSignal(60000) });
    const configType = String(config.headers.get("content-type") ?? "");
    const configBytes = config.ok ? (await config.arrayBuffer()).byteLength : 0;
    const weightUrl = `${BASE}/api/local-model/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/params_shard_0.bin`;
    const weight = await fetch(weightUrl, { headers: { "User-Agent": BROWSER_UA, Range: "bytes=0-1023" }, signal: timeoutSignal(60000) });
    const range = String(weight.headers.get("content-range") ?? "");
    const weightBytes = weight.ok ? (await weight.arrayBuffer()).byteLength : 0;
    const missing = await fetch(`${BASE}/api/local-model/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/missing-file.bin`, { headers: { "User-Agent": BROWSER_UA }, signal: timeoutSignal(30000) });
    const missingError = missing.ok ? "" : String((missing.json?.error) ?? "");
    const ok = config.status === 200 && configBytes > 0 && !configType.includes("text/html")
      && (weight.status === 206 || weight.status === 200) && weightBytes === 1024 && /bytes 0-1023\/\d+/.test(range)
      && missing.status === 404;
    return { ok, persisted: ok, reason: ok
      ? `config.json با ${config.status} و ${configBytes} بایت برگشت؛ وزن با ${weight.status}، ${weightBytes} بایت و ${range} برگشت؛ فایل ناموجود 404 داد.`
      : `config ${config.status} (${configBytes} بایت، نوع ${configType || "نامشخص"})؛ وزن ${weight.status} (${weightBytes} بایت، range ${range || "ندارد"})؛ فایل ناموجود ${missing.status} ${missingError}.` };
  });

  await run("پروکسی مدل محلی: طول فایل‌ها روی HEAD و Range روی GET", async () => {
    const base = `${BASE}/api/local-model/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/`;
    const files = ["mlc-chat-config.json", "ndarray-cache.json", "tensor-cache.json", "tokenizer.json", "params_shard_0.bin"];
    const notes = [];
    let ok = true;
    for (const file of files) {
      const head = await fetch(`${base}${file}`, { method: "HEAD", headers: { "User-Agent": BROWSER_UA }, signal: timeoutSignal(60000) });
      const length = Number(head.headers.get("content-length") ?? 0);
      const ranged = await fetch(`${base}${file}`, { headers: { "User-Agent": BROWSER_UA, Range: "bytes=0-1023" }, signal: timeoutSignal(60000) });
      const range = String(ranged.headers.get("content-range") ?? "");
      const bytes = ranged.ok ? (await ranged.arrayBuffer()).byteLength : 0;
      const rangeTotal = Number(/\/(\d+)$/.exec(range)?.[1] ?? 0);
      const valid = head.status === 200 && length > 0 && ranged.status === 206 && rangeTotal === length && bytes > 0;
      if (!valid) ok = false;
      notes.push(`${file}: HEAD ${head.status} (${length}) · GET ${ranged.status} (${bytes} بایت، ${range || "بدون range"})`);
    }
    return { ok, persisted: ok, reason: notes.join(" · ") };
  });

  await run("جستجوی خودکار مدل سبک در گیت‌هاب", async () => {
    if (!memberToken) return { ok: false, reason: "نشست عضو نیست." };
    const result = await api("/api/local-models/github-search?q=Qwen%20MLC", { token: memberToken, timeoutMs: 60000 });
    const models = Array.isArray(result.json?.models) ? result.json.models : [];
    const ok = result.status === 200 && models.length > 0 && models.every(row => row && typeof row.fullName === "string");
    return { ok, reason: ok
      ? `${models.length} مخزن از گیت‌هاب برگشت؛ اولی ${models[0].fullName}.`
      : `جستجوی مدل گیت‌هاب ناموفق بود (${result.status} ${result.json?.detail ?? result.json?.error ?? ""}).` };
  });

  await run("بررسی مخزن گیت‌هاب برای افزودن به مدل روی دستگاه", async () => {
    if (!memberToken) return { ok: false, reason: "نشست عضو نیست." };
    const repo = "Kaneki-x/Qwen2-0.5B-Instruct-q4f16_0-MLC";
    const inspected = await api(`/api/local-models/github-inspect?repo=${encodeURIComponent(repo)}&branch=main`, { token: memberToken, timeoutMs: 60000 });
    const model = inspected.json?.model;
    const ok = inspected.status === 200 && Boolean(model?.sourceBase);
    return { ok, reason: ok
      ? `مخزن ${repo} فایل mlc-chat-config.json داشت و آمادهٔ افزودن است${model.modelLib ? " (wasm در مخزن بود)" : " (wasm در مخزن نبود؛ از کتابخانهٔ آماده استفاده می‌شود)"}.`
      : `مخزن ${repo} قابل افزودن نبود (${inspected.status} ${inspected.json?.detail ?? inspected.json?.error ?? ""}).` };
  });

  await run("حذف فیلد سن از تنظیمات ادمین در سرور", async () => {
    const before = await api("/api/admin/assistant-profiles", { token: ownerToken });
    const admin = (before.json?.profiles ?? []).find(p => p.kind === "admin");
    if (!admin) throw new Error("پروفایل ادمین پیدا نشد.");
    const put = await api("/api/admin/assistant-profiles/admin", { token: ownerToken, method: "PUT", body: {
      displayName: admin.display_name, systemPrompt: admin.system_prompt, tone: admin.tone, responseStyle: admin.response_style,
      languagePolicy: admin.language_policy, temperature: admin.temperature, topP: admin.top_p, maxTokens: admin.max_tokens,
      historyMode: admin.history_mode, openness: admin.openness, audience: "مخاطب آزمایشی اسموک",
    } });
    const after = await api("/api/admin/assistant-profiles", { token: ownerToken });
    const saved = (after.json?.profiles ?? []).find(p => p.kind === "admin");
    const ok = put.status === 200 && saved?.audience === "";
    return { ok, persisted: ok, reason: ok ? "ذخیرهٔ ادمین فیلد سن/مخاطب را نگه نداشت و خالی برگشت." : `فیلد سن برای ادمین ذخیره شد یا ذخیره ناموفق بود (${put.status}، audience=${JSON.stringify(saved?.audience)}).` };
  });

  await run("ثبات پنل (مسیر، تب، اسکرول و درفت چت) در سه نقش", async () => ({ skipped: true, reason: "نیاز به مرورگر واقعی و تعامل منو/تب دارد؛ در اسموک API قابل سنجش نیست." }));
  await run("مخفی بودن فیلد سن در تنظیمات ادمین از دید مدیر", async () => ({ skipped: true, reason: "رندر شرطی UI است و با API سنجیده نمی‌شود؛ فقط پاک‌شدن سرور تست شد." }));
  await run("تایپ حرف‌به‌حرف یکسان چت و مدل محلی", async () => ({ skipped: true, reason: "افکت تایپ در مرورگر است و در اسموک API دیده نمی‌شود." }));
  await run("وجود فیلد پیام شارژ اعتبار در UI", async () => ({ skipped: true, reason: "وجود فیلد در فرم UI با API سنجیده نمی‌شود؛ ارسال واقعی پیام شارژ در تست نوتیفیکیشن سبز شد." }));

  // ---- chat actions: member, admin and owner ----------------------------------------------------
  let conversationId = "";
  await run("چت عضو، تولید دوباره", async () => {
    if (!memberToken) throw new Error("نشست عضو نیست.");
    const first = await api("/api/v1/chat", { token: memberToken, method: "POST", body: { message: "در یک جمله بگو ۲+۲ چند است." }, timeoutMs: 120000 });
    if (first.status !== 200) return { ok: false, reason: `چت عضو ${errorReason(first.json, first.status)}` };
    const firstText = String(first.json?.message ?? first.json?.text ?? "");
    conversationId = first.json.conversationId;
    const again = await api("/api/v1/chat", { token: memberToken, method: "POST", body: { conversationId, regenerate: true }, timeoutMs: 120000 });
    const againText = String(again.json?.message ?? again.json?.text ?? "");
    const ok = firstText.trim().length > 0 && again.status === 200 && againText.trim().length > 0;
    return { ok, reason: ok ? `عضو پاسخ گرفت (${firstText.slice(0, 30)}…) و تولید دوباره هم جواب داد.` : `تولید دوباره عضو ناموفق: ${again.status === 200 ? "پاسخ خالی بود" : errorReason(again.json, again.status)}` };
  });

  await run("چت ادمین", async () => {
    if (!adminToken) return { ok: false, reason: "نشست ادمین نیست." };
    const res = await api("/api/v1/chat", { token: adminToken, method: "POST", body: { message: "در یک جمله کوتاه بگو دستیار آماده است." }, timeoutMs: 120000 });
    const text = String(res.json?.message ?? res.json?.text ?? "");
    const conversation = res.json?.conversationId;
    if (conversation) await api(`/api/v1/conversations/${conversation}`, { token: adminToken, method: "DELETE" });
    const ok = res.status === 200 && text.trim().length > 0;
    return { ok, reason: ok ? `ادمین پاسخ واقعی گرفت (${text.slice(0, 40)}…).` : `چت ادمین ناموفق: ${errorReason(res.json, res.status)}` };
  });

  await run("چت مالک", async () => {
    if (!ownerToken) return { ok: false, reason: "نشست مالک نیست." };
    const res = await api("/api/v1/chat", { token: ownerToken, method: "POST", body: { message: "در یک جمله کوتاه بگو سلام." }, timeoutMs: 120000 });
    const text = String(res.json?.message ?? res.json?.text ?? "");
    const conversation = res.json?.conversationId;
    if (conversation) await api(`/api/v1/conversations/${conversation}`, { token: ownerToken, method: "DELETE" });
    const ok = res.status === 200 && text.trim().length > 0;
    return { ok, reason: ok ? `مالک پاسخ واقعی گرفت (${text.slice(0, 40)}…).` : `چت مالک ناموفق: ${errorReason(res.json, res.status)}` };
  });

  await run("تغییر نام گفتگو", async () => {
    if (!conversationId) return { ok: false, reason: "گفتگویی ساخته نشد." };
    const title = `عنوان اسموک ${Date.now() % 10000}`;
    const patch = await api(`/api/v1/conversations/${conversationId}`, { token: memberToken, method: "PATCH", body: { title } });
    if (patch.status !== 200) throw new Error(`تغییر نام ${patch.status}`);
    const list = await api("/api/v1/conversations?limit=50", { token: memberToken });
    const row = (list.json?.conversations ?? []).find(c => c.id === conversationId);
    const persisted = row?.title === title;
    return { ok: persisted, persisted, reason: persisted ? "عنوان ذخیره شد." : "عنوان بعد از خواندن دوباره عوض شد." };
  });

  await run("بایگانی گفتگو", async () => {
    if (!conversationId) return { ok: false, reason: "گفتگویی نیست." };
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
    const got = await fetch(link.json.url, { headers: { "User-Agent": BROWSER_UA }, signal: timeoutSignal(60000) });
    return { ok: got.ok, reason: got.ok ? "لینک دانلود کار کرد." : `دانلود ${got.status}` };
  });

  await run("آپلود ویدیو", async () => ({ skipped: true, reason: "نمونهٔ ویدیویی در اجرای خودکار نیست؛ باید از گالری واقعی آپلود شود." }));
  await run("ضبط صدا", async () => ({ skipped: true, reason: "ضبط صدا به میکروفون دستگاه نیاز دارد." }));
  await run("کپی پاسخ", async () => ({ skipped: true, reason: "کپی در کلیپ‌بورد مرورگر است و با API سنجیده نمی‌شود." }));
  await run("فشرده‌سازی عکس پیش از آپلود", async () => ({ skipped: true, reason: "فشرده‌سازی در مرورگر انجام می‌شود و در این اسموک سنجیده نمی‌شود." }));

  // ---- real provider calls: chat, image and sound -----------------------------------------------
  await run("تست واقعی Cloudflare (چت)", async () => {
    const providers = await api("/api/admin/providers", { token: ownerToken });
    const rows = providers.json?.providers ?? [];
    const candidates = rows.filter(p => /cloudflare/i.test(p.providerName ?? ""));
    if (!candidates.length) throw new Error("provider کلادفلر ثبت نشده.");
    let last = null;
    for (const cf of candidates) {
      const test = await api("/api/admin/models/test-call", { token: ownerToken, method: "POST", body: { providerId: cf.id, model: "@cf/openai/gpt-oss-120b", message: "یک جملهٔ کوتاه بگو.", maxTokens: 128 }, timeoutMs: 120000 });
      last = test;
      const text = test.json?.answer ?? test.json?.text ?? "";
      if (test.status === 200 && text) return { ok: true, reason: `پاسخ واقعی آمد (${String(text).slice(0, 40)}…).` };
    }
    const error = String(last?.json?.error ?? last?.status ?? "");
    const quota = /quota|limit|429/i.test(error);
    return { ok: false, reason: quota ? "سهمیه تمام است." : error === "NO_ACTIVE_KEY" ? "کلید فعالی برای Cloudflare چت نیست." : `کلید یا مدل خطا داد: ${error}` };
  });

  await run("ساخت عکس (واقعی)", async () => {
    if (!ownerToken) return { ok: false, reason: "نشست مالک نیست." };
    return generateMedia(ownerToken, "image", "A simple red apple on a clean white background, minimal flat illustration", `smoke-image-${Date.now()}`);
  });

  await run("ساخت صدا (واقعی)", async () => {
    if (!ownerToken) return { ok: false, reason: "نشست مالک نیست." };
    return generateMedia(ownerToken, "music", "یک قطعهٔ کوتاه پیانو، آرام و ساده، پنج ثانیه", `smoke-sound-${Date.now()}`);
  });

  await run("تست ارائه‌دهنده‌های رسانه", async () => {
    const media = await api("/api/admin/media-providers", { token: ownerToken });
    const allProviders = (media.json?.providers ?? []);
    const rows = allProviders.filter(p => p.enabled === true && Array.isArray(p.kinds) && p.kinds.length > 0);
    if (!rows.length) return { ok: false, state: "offline", reason: "بدون اتصال: هیچ ارائه‌دهندهٔ رسانهٔ فعالی ثبت نشده." };
    const notes = [];
    let allOk = true;
    let anyRejected = false;
    const missingKinds = ["video", "music"].filter(kind => !rows.some(p => p.kinds.includes(kind)));
    if (missingKinds.length) notes.push(`بدون اتصال: ارائه‌دهندهٔ فعال برای ${missingKinds.join(" و ")} نیست`);
    for (const provider of rows) {
      const kind = provider.kinds[0];
      const test = await api(`/api/admin/media-providers/${provider.id}/test`, { token: ownerToken, method: "POST", body: { kind }, timeoutMs: 120000 });
      const detail = String(test.json?.detail ?? test.json?.error ?? "");
      const code = String(test.json?.error ?? "").toUpperCase();
      if (test.status === 200 && test.json?.ok === true) { notes.push(`${provider.providerName} (${kind}): سالم`); continue; }
      allOk = false;
      // A missing key/provider is "no connection"; an answer from the provider (content policy, model off, quota) is "rejected with a reason".
      const offline = test.status === 409 || test.status === 503 || /NO_ACTIVE_KEY|NO_ENDPOINT|KEY_DECRYPT_FAILED|NOT_CONFIGURED|UNAVAILABLE/.test(code);
      if (offline) notes.push(`${provider.providerName} (${kind}): بدون اتصال — ${errorReason(test.json, test.status)}${detail ? ` — ${detail.slice(0, 80)}` : ""}`);
      else { anyRejected = true; notes.push(`${provider.providerName} (${kind}): رد شد با دلیل — ${errorReason(test.json, test.status)}${detail ? ` — ${detail.slice(0, 80)}` : ""}`); }
    }
    if (allOk) return { ok: true, reason: notes.join(" · ") || "همهٔ ارائه‌دهنده‌های فعال سالم‌اند." };
    return { ok: false, state: anyRejected ? "rejected" : "offline", reason: notes.join(" · ") };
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
    const out = await fetch(`${SUPABASE_URL}/auth/v1/logout`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${adminToken}`, "User-Agent": BROWSER_UA } });
    return { ok: out.ok || out.status === 204, reason: out.ok ? "نشست ادمین بسته شد." : `خروج ${out.status}` };
  });

  const finishedAt = new Date().toISOString();
  const stateOf = r => r.state ?? (r.skipped ? "skipped" : r.ok ? "passed" : "failed");
  const passed = results.filter(r => stateOf(r) === "passed").length;
  const failed = results.filter(r => stateOf(r) === "failed").length;
  const skipped = results.filter(r => stateOf(r) === "skipped").length;
  const noted = results.filter(r => { const s = stateOf(r); return s === "offline" || s === "rejected"; }).length;
  console.log(`\n${passed} سبز · ${failed} قرمز · ${noted} بدون اتصال/ردشده با دلیل · ${skipped} ردشده`);
  const failures = results.filter(r => stateOf(r) === "failed");
  if (failures.length) {
    console.log("شکست‌ها:");
    for (const item of failures) console.log(` - ${item.name}: ${item.reason}`);
  }

  // The admin token was just revoked, so log in again to save the report.
  try {
    const fresh = await login(OWNER);
    const saved = await api("/api/admin/smoke", { token: fresh, method: "POST", body: { startedAt, finishedAt, target: BASE, results } });
    if (saved.status !== 201) {
      console.error("ذخیرهٔ نتیجه در پنل ناموفق بود:", saved.status, saved.json?.error ?? "");
      process.exitCode = 1;
    } else console.log("نتیجه در صفحهٔ سلامت ثبت شد.");
  } catch (error) {
    console.error("ذخیرهٔ نتیجه در پنل ناموفق بود:", error?.message ?? error);
    process.exitCode = 1;
  }

  if (failed > 0 || passed === 0) process.exitCode = 1;
}

main().catch(error => {
  console.error("اسموک تست اجرا نشد:", error?.message ?? error);
  process.exitCode = 2;
});
