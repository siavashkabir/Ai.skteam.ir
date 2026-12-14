import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { requireMember } from "./lib/api";
import { isAdminRole } from "./lib/roles";
import { createServiceRoleClient } from "./supabase";

/**
 * One small search for the whole panel (Ctrl+K).
 *
 * The server does the work: every group asks for at most 5 rows and the query is capped at 80
 * characters, so a search never scans a table. A member only sees their own conversations; models,
 * providers, error codes, admin events and members are for admin and super_admin only.
 */

const LIMIT = 5;
const MAX_QUERY = 80;

/** The error codes a member or admin may see, with a short Persian name. Pure, so it can be tested. */
export const ERROR_CODES: Array<{ code: string; fa: string }> = [
  { code: "UNAUTHORIZED", fa: "نشست تمام شده" },
  { code: "RATE_LIMITED", fa: "درخواست‌های زیاد؛ کمی صبر کن" },
  { code: "INSUFFICIENT_CREDITS", fa: "اعتبار کافی نیست" },
  { code: "DAILY_MESSAGE_LIMIT", fa: "سقف پیام امروز پر شده" },
  { code: "DAILY_TOKEN_LIMIT", fa: "سقف توکن امروز پر شده" },
  { code: "AI_NOT_CONFIGURED", fa: "اتصال مدل آماده نیست" },
  { code: "AI_ALL_PROVIDERS_FAILED", fa: "هیچ مدلی پاسخ نداد" },
  { code: "AI_NO_KEY_AVAILABLE", fa: "کلید فعالی برای مدل نیست" },
  { code: "AI_TIMEOUT", fa: "پاسخ دیر شد و مهلت تمام شد" },
  { code: "EMPTY_ANSWER", fa: "پاسخ خالی برگشت" },
  { code: "BROKEN_ANSWER", fa: "پاسخ خراب و ناخوانا بود" },
  { code: "STREAM_TIMEOUT", fa: "اتصال استریم قطع شد" },
  { code: "ACCOUNT_SUSPENDED", fa: "حساب موقتاً محدود شده" },
  { code: "SESSION_REVOKED", fa: "این نشست از پنل بسته شده" },
  { code: "QUOTA_EXCEEDED", fa: "سهمیه تمام شده" },
];

/** Filters the error-code list by a lower-case query. Kept pure for a fast unit test. */
export function matchErrorCodes(query: string): Array<{ code: string; fa: string }> {
  const term = query.trim().toLowerCase();
  if (term.length < 2) return [];
  return ERROR_CODES.filter(item => item.code.toLowerCase().includes(term) || item.fa.includes(term)).slice(0, LIMIT);
}

export type SearchItem = { id: string; title: string; snippet: string; kind: string; target: string; targetId?: string };
export type SearchGroup = { id: string; title: string; items: SearchItem[] };

const short = (value: unknown, max = 90): string => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function registerSearchRoutes(app: Hono<AppEnv>): void {
  app.get("/api/search", async c => {
    const session = await requireMember(c);
    const query = (c.req.query("q") ?? "").trim().slice(0, MAX_QUERY);
    if (query.length < 2) return c.json({ query, groups: [] as SearchGroup[] });
    const pattern = `%${query.replace(/[%_]/g, "")}%`;
    const svc = createServiceRoleClient();
    const { data: profile } = svc
      ? await svc.from("profiles").select("role").eq("id", session.user.id).maybeSingle()
      : { data: null };
    const isAdmin = isAdminRole(profile?.role);
    const groups: SearchGroup[] = [];

    // ---- Own conversations and their messages (RLS keeps a member inside their own data) --------
    const { data: conversations } = await session.client
      .from("conversations")
      .select("id,title,updated_at")
      .eq("owner_id", session.user.id)
      .ilike("title", pattern)
      .order("updated_at", { ascending: false })
      .limit(LIMIT);
    if ((conversations ?? []).length > 0) {
      groups.push({
        id: "conversations", title: "گفتگوها",
        items: (conversations ?? []).map(row => ({ id: String(row.id), title: short(row.title, 80) || "بدون عنوان", snippet: "گفتگوی شما", kind: "conversation", target: "chat", targetId: String(row.id) })),
      });
    }

    const { data: messageRows } = await session.client
      .from("messages")
      .select("id,conversation_id,body,actor,created_at")
      .ilike("body", pattern)
      .order("created_at", { ascending: false })
      .limit(LIMIT);
    if ((messageRows ?? []).length > 0) {
      groups.push({
        id: "messages", title: "پیام‌ها",
        items: (messageRows ?? []).map(row => {
          const body = String(row.body ?? "");
          const at = body.toLowerCase().indexOf(query.toLowerCase());
          const start = Math.max(at - 30, 0);
          return {
            id: String(row.id),
            title: short(body.slice(start, start + 110)) || "پیام",
            snippet: row.actor === "member" ? "پیام شما" : "پاسخ دستیار",
            kind: "message",
            target: "chat",
            targetId: String(row.conversation_id),
          };
        }),
      });
    }

    // ---- Admin-only groups ----------------------------------------------------------------------
    if (isAdmin) {
      if (svc) {
        const [models, providers, members, events] = await Promise.all([
          svc.from("ai_models").select("id,catalog_key,provider_connections(display_name,provider_name)").ilike("catalog_key", pattern).limit(LIMIT),
          svc.from("provider_connections").select("id,provider_name,display_name,enabled").or(`provider_name.ilike.${pattern},display_name.ilike.${pattern}`).limit(LIMIT),
          svc.from("profiles").select("id,display_name,role").ilike("display_name", pattern).limit(LIMIT),
          svc.from("audit_logs").select("id,action,created_at").ilike("action", pattern).order("created_at", { ascending: false }).limit(LIMIT),
        ]);

        if ((models.data ?? []).length > 0) {
          groups.push({
            id: "models", title: "مدل‌ها",
            items: (models.data ?? []).map(row => {
              const provider = (row as { provider_connections?: { display_name?: string | null; provider_name?: string | null } | null }).provider_connections;
              return { id: String(row.id), title: String(row.catalog_key), snippet: provider?.display_name ?? provider?.provider_name ?? "مدل", kind: "model", target: "admin", targetId: "catalog" };
            }),
          });
        }
        if ((providers.data ?? []).length > 0) {
          groups.push({
            id: "providers", title: "ارائه‌دهنده‌ها",
            items: (providers.data ?? []).map(row => ({
              id: String(row.id), title: String((row as { display_name?: string | null }).display_name ?? (row as { provider_name: string }).provider_name),
              snippet: (row as { enabled?: boolean }).enabled ? "فعال" : "غیرفعال", kind: "provider", target: "admin", targetId: "models",
            })),
          });
        }
        if ((members.data ?? []).length > 0) {
          groups.push({
            id: "members", title: "اعضا",
            items: (members.data ?? []).map(row => ({
              id: String(row.id), title: String((row as { display_name?: string | null }).display_name ?? "بدون نام"),
              snippet: String((row as { role?: string }).role ?? "member"), kind: "member", target: "admin", targetId: "members",
            })),
          });
        }
        if ((events.data ?? []).length > 0) {
          groups.push({
            id: "events", title: "رویدادهای مدیر",
            items: (events.data ?? []).map(row => ({
              id: String(row.id), title: String(row.action), snippet: new Date(String(row.created_at)).toLocaleString("fa-IR"),
              kind: "event", target: "events",
            })),
          });
        }
      }
      const codes = matchErrorCodes(query);
      if (codes.length > 0) {
        groups.push({
          id: "errors", title: "کدهای خطا",
          items: codes.map(item => ({ id: item.code, title: item.code, snippet: item.fa, kind: "error", target: "help" })),
        });
      }
    }

    return c.json({ query, groups });
  });
}
