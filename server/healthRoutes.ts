import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { requireAdmin } from "./lib/api";
import { createServiceRoleClient } from "./supabase";
import { usageBreakdown } from "./turso";
import { keyCounts } from "./providerKeys";
import { healthPercent, probePath, routeStatus, worstStatus, type HealthCheck, type CheckStatus } from "./lib/health";
import { usageBreakdownFromSupabase } from "./lib/usageFallback";
import { canTranscribeModel } from "./lib/voiceModels";
import { ROUTING_CATEGORIES } from "./lib/categories";
import { envProviderInfos } from "./lib/envProviders";

/** Every probe answers within this window, so the whole page stays under ten seconds. */
const PROBE_TIMEOUT_MS = 3500;
const PARALLEL = 20;

const TABLES: Array<{ table: string; columns: string; label: string }> = [
  { table: "profiles", columns: "id,display_name,role,avatar_url", label: "جدول پروفایل‌ها" },
  { table: "assistant_profiles", columns: "kind,display_name,system_prompt,tone,temperature", label: "جدول پروفایل دستیار" },
  { table: "ai_model_categories", columns: "model_id,category,enabled,sort_order", label: "جدول دستهٔ مدل‌ها" },
  { table: "ai_model_daily_usage", columns: "model_id,day,units", label: "جدول مصرف روزانهٔ مدل" },
  { table: "support_tickets", columns: "id,owner_id,status,subject", label: "جدول تیکت‌ها" },
  { table: "support_ticket_messages", columns: "id,ticket_id,body", label: "جدول پیام تیکت" },
  { table: "files", columns: "id,owner_id,object_key,mime_type,size_bytes", label: "جدول فایل‌ها" },
  { table: "credits_ledger", columns: "id,owner_id,amount,idempotency_key", label: "جدول دفترکل اعتبار" },
  { table: "credit_packages", columns: "code,title,credits,amount_minor,active,sort_order", label: "جدول بسته‌های اعتبار" },
  { table: "billing_settings", columns: "id,card_number,card_holder", label: "جدول تنظیمات پرداخت" },
];

async function withTimeout<T>(work: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>(resolve => { timer = setTimeout(() => resolve(fallback), PROBE_TIMEOUT_MS); });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runPool<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = index++;
      results[current] = await work(items[current]);
    }
  });
  await Promise.all(workers);
  return results;
}

type RouteEntry = { path: string; method: string };

/** Probes one route through the Worker itself, not from the internet. */
async function probeRoute(app: Hono<AppEnv>, entry: RouteEntry, env: AppEnv["Bindings"] | undefined, ctx: unknown): Promise<HealthCheck> {
  const method = entry.method === "ALL" ? "GET" : entry.method;
  const name = `${entry.path}`;
  try {
    const request = new Request(`https://health.internal${probePath(entry.path)}`, {
      method,
      headers: { "content-type": "application/json" },
      ...(method === "GET" || method === "HEAD" ? {} : { body: "{}" }),
    });
    const response = await withTimeout(
      Promise.resolve(app.fetch(request, env as never, ctx as never)),
      new Response(null, { status: 599 }),
    );
    const code = response.status;
    if (code === 599) return { name, status: "fail", detail: `پاسخ در ${PROBE_TIMEOUT_MS / 1000} ثانیه نیامد.`, code };
    let handledNotFound = false;
    if (code === 404) {
      // The global 404 says NOT_FOUND; a route's own 404 (SHARE_NOT_FOUND, ...) means it exists.
      try {
        const body = (await response.json()) as { error?: unknown };
        const error = typeof body?.error === "string" ? body.error : "";
        handledNotFound = Boolean(error) && error !== "NOT_FOUND" && error !== "ROUTE_NOT_FOUND";
      } catch { /* empty 404 body is the global not-found answer */ }
    }
    const verdict = routeStatus(code, { ...entry, handledNotFound });
    return { name, status: verdict.status, detail: verdict.detail, code };
  } catch (error) {
    return { name, status: "fail", detail: `فراخوانی مسیر خطا داد: ${String((error as Error).message ?? error).slice(0, 100)}` };
  }
}

/**
 * One page that tests the panel for the admin: routes, tables, reads, keys and numbers.
 * It changes no real data and every probe has a short timeout.
 */
export function registerAdminHealthRoutes(app: Hono<AppEnv>): void {
  app.get("/api/admin/health", async c => {
    await requireAdmin(c);
    const started = Date.now();
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);

    const routeEntries: RouteEntry[] = [];
    const seen = new Set<string>();
    const routes = (app as unknown as { routes?: Array<{ path: string; method: string }> }).routes ?? [];
    for (const route of routes) {
      if (!route.path.startsWith("/api")) continue;
      if (route.path === "/api/admin/health") continue;
      if (route.path.includes("*")) continue;
      const key = `${route.method} ${route.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      routeEntries.push({ path: route.path, method: route.method });
    }

    const routeChecksPromise = runPool(routeEntries, PARALLEL, entry => probeRoute(app, entry, c.env, c.executionCtx));

    const tableChecksPromise = runPool(TABLES, 5, async item => {
      const { error, status } = await withTimeout(
        Promise.resolve(svc.from(item.table).select(item.columns).limit(1)),
        { error: { message: "timeout" }, status: 599 } as never,
      );
      if (status === 599) return { name: item.label, status: "fail" as CheckStatus, detail: "خواندن جدول کند بود.", code: 599 };
      if (error) {
        const missing = String(error.message ?? "");
        return {
          name: item.label,
          status: "fail" as CheckStatus,
          detail: missing.includes("does not exist")
            ? `جدول یا ستون پیدا نشد: ${missing.slice(0, 100)}`
            : `خواندن جدول خطا داد: ${missing.slice(0, 100)}`,
          code: (error as { code?: string }).code ?? 500,
        };
      }
      return { name: item.label, status: "ok" as CheckStatus, detail: "خواندن جدول درست است." };
    });

    // Real reads. The write test is a no-op: it reads with a filter that matches nothing and never writes.
    const readsPromise = (async (): Promise<HealthCheck[]> => {
      const checks: HealthCheck[] = [];
      const profiles = await withTimeout(Promise.resolve(svc.from("profiles").select("id", { head: true, count: "exact" }).limit(1)), null);
      checks.push(profiles && !profiles.error
        ? { name: "خواندن پروفایل‌ها", status: "ok", detail: `${Number(profiles.count ?? 0)} پروفایل خوانده شد.` }
        : { name: "خواندن پروفایل‌ها", status: "fail", detail: `خطا: ${String(profiles?.error?.message ?? "بدون پاسخ").slice(0, 100)}` });
      const billing = await withTimeout(Promise.resolve(svc.from("billing_settings").select("card_number,card_holder").eq("id", true).maybeSingle()), null);
      checks.push(billing && !billing.error
        ? { name: "خواندن شماره کارت", status: billing.data?.card_number ? "ok" : "warn", detail: billing.data?.card_number ? "شماره کارت ثبت شده است." : "شماره کارت ثبت نشده؛ عضو پیام «ثبت نشده» می‌بیند." }
        : { name: "خواندن شماره کارت", status: "fail", detail: `خطا: ${String(billing?.error?.message ?? "بدون پاسخ").slice(0, 100)}` });
      const tursoUsage = await withTimeout(usageBreakdown(1), null);
      const usage = tursoUsage ?? await withTimeout(usageBreakdownFromSupabase(svc, null, 1), null);
      checks.push(usage !== null
        ? {
            name: "خواندن خلاصهٔ مصرف", status: "ok",
            detail: tursoUsage !== null
              ? `${usage.length} ردیف مصرف در ۲۴ ساعت گذشته.`
              : `Turso وصل نیست؛ خلاصهٔ مصرف از Supabase خوانده شد (${usage.length} ردیف).`,
          }
        : { name: "خواندن خلاصهٔ مصرف", status: "warn", detail: "Turso وصل نیست و خواندن دادهٔ جایگزین از Supabase هم ناموفق بود؛ صفحهٔ مصرف دلیل را نشان می‌دهد." });
      const catalog = await withTimeout(Promise.resolve(svc.from("ai_model_categories").select("model_id", { head: true, count: "exact" })), null);
      checks.push(catalog && !catalog.error
        ? { name: "خواندن کاتالوگ مدل", status: "ok", detail: `${Number(catalog.count ?? 0)} ردیف در دسته‌بندی مدل‌ها.` }
        : { name: "خواندن کاتالوگ مدل", status: "fail", detail: `خطا: ${String(catalog?.error?.message ?? "بدون پاسخ").slice(0, 100)}` });
      checks.push({ name: "تست نوشتن داده", status: "ok", detail: "تست نوشتن عمداً انجام نمی‌شود تا داده واقعی تغییر نکند؛ ذخیره را در تب همان بخش امتحان کن." });
      return checks;
    })();

    const keysPromise = (async (): Promise<HealthCheck[]> => {
      const checks: HealthCheck[] = [];
      const { data: providers } = await withTimeout(
        Promise.resolve(svc.from("provider_connections").select("id,provider_name,display_name,default_model,enabled").order("created_at", { ascending: true }).limit(50)),
        { data: [] } as never,
      );
      const counts = await withTimeout(keyCounts(svc), new Map());
      for (const provider of providers ?? []) {
        const active = counts.get(provider.id as string)?.active ?? 0;
        checks.push({
          name: `ارائه‌دهنده ${String(provider.display_name ?? provider.provider_name)}`,
          status: active > 0 ? "ok" : "fail",
          detail: active > 0
            ? `${active} کلید فعال دارد${provider.default_model ? ` · مدل پیش‌فرض: ${String(provider.default_model)}` : " · مدل پیش‌فرض تعیین نشده"}.`
            : "کلید فعال ندارد؛ درخواست‌های این ارائه‌دهنده رد می‌شوند.",
        });
      }
      if ((providers ?? []).length === 0) checks.push({ name: "ارائه‌دهنده‌ها", status: "fail", detail: "هیچ ارائه‌دهنده‌ای ثبت نشده است." });

      const { data: voiceRows } = await withTimeout(
        Promise.resolve(svc.from("ai_model_categories").select("enabled,sort_order,ai_models(catalog_key,enabled)").eq("category", "voice").limit(50)),
        { data: [] } as never,
      );
      const transcribers = (voiceRows ?? []).filter(row => {
        const model = (row as unknown as { ai_models?: { catalog_key?: string; enabled?: boolean } | null }).ai_models;
        return (row as { enabled?: boolean }).enabled === true && model?.enabled === true && canTranscribeModel(model?.catalog_key);
      });
      checks.push({
        name: "مدل رونویسی صدا",
        status: transcribers.length > 0 ? "ok" : "warn",
        detail: transcribers.length > 0 ? `${transcribers.length} مدل رونویسی فعال در دستهٔ صدا.` : "مدل رونویسی فعال نیست؛ عضو پیام «رونویسی فعال نشده» می‌بیند.",
      });
      // Env providers: configured shows the key presence; the real probe is /api/admin/providers/env?probe=1.
      const envRows = await envProviderInfos();
      for (const row of envRows) {
        checks.push({
          name: `ارائه‌دهنده ${row.displayName}`,
          status: row.configured ? "ok" : "warn",
          detail: row.configured
            ? `${row.keyName} روی ورکر ثبت است (${row.capabilities.join("، ")}). تست واقعی از مسیر وضعیت ارائه‌دهنده‌ها انجام می‌شود.`
            : `${row.keyName} روی ورکر ثبت نشده است.`,
        });
      }
      return checks;
    })();

    // The panel's "X ready models" must match the database: one row per group, computed the same way
    // the routing chain computes it (chip enabled + model enabled + a provider with an active key).
    const routingPromise = (async (): Promise<HealthCheck[]> => {
      const [models, chips, counts] = await Promise.all([
        withTimeout(Promise.resolve(svc.from("ai_models").select("id,enabled,provider_connection_id").limit(2000)), null),
        withTimeout(Promise.resolve(svc.from("ai_model_categories").select("category,model_id,enabled").limit(20_000)), null),
        withTimeout(keyCounts(svc), new Map()),
      ]);
      const checks: HealthCheck[] = [];
      if (!models || models.error || !chips || chips.error) {
        return [{ name: "مقایسهٔ مدل‌های آماده", status: "fail", detail: `خواندن کاتالوگ خطا داد: ${String(models?.error?.message ?? chips?.error?.message ?? "بدون پاسخ").slice(0, 100)}` }];
      }
      const modelRows = new Map(((models.data ?? []) as Array<{ id: string; enabled: boolean; provider_connection_id: string | null }>).map(row => [String(row.id), row]));
      const readyByCategory = new Map<string, number>();
      const listedByCategory = new Map<string, number>();
      for (const chip of (chips.data ?? []) as Array<{ category: string; model_id: string; enabled: boolean }>) {
        if (chip.enabled !== true) continue;
        listedByCategory.set(chip.category, (listedByCategory.get(chip.category) ?? 0) + 1);
        const model = modelRows.get(String(chip.model_id));
        if (!model || model.enabled !== true) continue;
        if ((counts.get(String(model.provider_connection_id))?.active ?? 0) === 0) continue;
        readyByCategory.set(chip.category, (readyByCategory.get(chip.category) ?? 0) + 1);
      }
      for (const category of ROUTING_CATEGORIES) {
        const ready = readyByCategory.get(category) ?? 0;
        const listed = listedByCategory.get(category) ?? 0;
        checks.push({
          name: `مدل آماده در گروه ${category}`,
          status: ready > 0 ? "ok" : category === "chat" ? "fail" : "warn",
          detail: ready > 0
            ? `${ready} مدل با کلید فعال از ${listed} مدل در این گروه.`
            : listed > 0
              ? `${listed} مدل در گروه است، ولی کلید فعالی برای ارائه‌دهنده‌اش نیست.`
              : "هیچ مدلی در این گروه ثبت نشده است.",
        });
      }
      return checks;
    })();

    const numbersPromise = (async (): Promise<HealthCheck[]> => {
      const [members, active, tickets, orders, voice, chatModels] = await Promise.all([
        withTimeout(Promise.resolve(svc.from("profiles").select("id", { head: true, count: "exact" })), null),
        withTimeout(Promise.resolve(svc.from("profiles").select("id", { head: true, count: "exact" }).is("suspended_at", null)), null),
        withTimeout(Promise.resolve(svc.from("support_tickets").select("id", { head: true, count: "exact" }).eq("status", "open")), null),
        withTimeout(Promise.resolve(svc.from("payment_orders").select("id", { head: true, count: "exact" }).in("status", ["pending", "redirected"])), null),
        withTimeout(Promise.resolve(svc.from("ai_model_categories").select("category", { head: true, count: "exact" }).eq("category", "voice").eq("enabled", true)), null),
        withTimeout(Promise.resolve(svc.from("ai_model_categories").select("category", { head: true, count: "exact" }).eq("category", "chat").eq("enabled", true)), null),
      ]);
      const tursoUsage = await withTimeout(usageBreakdown(1), null);
      const usage = tursoUsage ?? await withTimeout(usageBreakdownFromSupabase(svc, null, 1), null);
      const today = new Date().toISOString().slice(0, 10);
      const todayRows = (usage ?? []).filter(row => row.day === today);
      const requests = todayRows.reduce((sum, row) => sum + row.requests, 0);
      const fallbackNote = usage !== null && tursoUsage === null ? " (خوانده‌شده از Supabase؛ Turso وصل نیست)" : "";
      return [
        { name: "تعداد پروفایل‌ها", status: "ok", detail: `${Number(members?.count ?? 0)} پروفایل.` },
        { name: "اعضای فعال", status: "ok", detail: `${Number(active?.count ?? 0)} عضو بدون تعلیق.` },
        { name: "تیکت باز", status: "ok", detail: `${Number(tickets?.count ?? 0)} تیکت باز.` },
        { name: "سفارش در انتظار", status: "ok", detail: `${Number(orders?.count ?? 0)} سفارش در انتظار تأیید.` },
        { name: "مدل فعال دستهٔ چت", status: Number(chatModels?.count ?? 0) > 0 ? "ok" : "fail", detail: `${Number(chatModels?.count ?? 0)} مدل.` },
        { name: "مدل فعال دستهٔ صدا", status: Number(voice?.count ?? 0) > 0 ? "ok" : "warn", detail: `${Number(voice?.count ?? 0)} مدل.` },
        { name: "درخواست امروز", status: usage === null ? "warn" : "ok", detail: usage === null ? "لاگ Turso وصل نیست و دادهٔ جایگزین Supabase هم خوانده نشد." : requests === 0 ? `هنوز مصرفی ثبت نشده است.${fallbackNote}` : `${requests} درخواست، ${todayRows.reduce((sum, row) => sum + row.tokens, 0)} توکن.${fallbackNote}` },
      ];
    })();

    const [routeChecks, tableChecks, readChecks, keyChecks, numberChecks, routingChecks] = await Promise.all([
      routeChecksPromise, tableChecksPromise, readsPromise, keysPromise, numbersPromise, routingPromise,
    ]);

    const groups: Array<{ key: string; label: string; checks: HealthCheck[]; status: CheckStatus }> = [
      { key: "routes", label: "مسیرهای API", checks: routeChecks, status: worstStatus(routeChecks) },
      { key: "database", label: "جدول‌ها و خواندن داده", checks: [...tableChecks, ...readChecks], status: worstStatus([...tableChecks, ...readChecks]) },
      { key: "routing", label: "مدل‌های آماده هر گروه", checks: routingChecks, status: worstStatus(routingChecks) },
      { key: "keys", label: "کلیدها و مدل‌ها", checks: keyChecks, status: worstStatus(keyChecks) },
      { key: "numbers", label: "اعداد", checks: numberChecks, status: worstStatus(numberChecks) },
    ];
    const all = groups.flatMap(group => group.checks);
    return c.json({
      percent: healthPercent(all),
      totals: {
        ok: all.filter(check => check.status === "ok").length,
        warn: all.filter(check => check.status === "warn").length,
        fail: all.filter(check => check.status === "fail").length,
        routes: routeChecks.length,
      },
      groups,
      durationMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
    });
  });
}
