import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "../env";
import { encryptSecret, providerKeyAad } from "../providerSecrets";
import { modelSupportsTools, withToolSupport } from "../lib/toolSupport";
import { ASSISTANT_TOOLS, AssistantError, INSTAGRAM_SYSTEM_PROMPT, buildAssistantSystemPrompt, runSocialAssistant } from "./assistant";
import { consumeSocialTokens, entitlementState, loadSocialEntitlement, SUBSCRIPTION_REQUIRED_MESSAGE } from "./entitlement";
import { instagramGateway } from "./instagramGateway";
import { registerDefaultSocialGateways, runSocialScheduler, sessionAad, publicAccount, normalizeConnectInput, generateActionImage, getActionCosts, publishActionNow, type ActionRow } from "./service";
import { AUTO_PUBLISH_CONFIRM_MESSAGE, loadAutoPublish, saveAutoPublish } from "./settings";
import { summarizeStatus, statusForPrompt } from "./status";
import { parseTehranSchedule } from "./time";
import { SESSION_EXPIRED_MESSAGE, SocialGatewayError } from "./types";

const HEX_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const OWNER = "11111111-1111-4111-8111-111111111111";
const ACCOUNT = "22222222-2222-4222-8222-222222222222";
const KEY_ID = "33333333-3333-4333-8333-333333333333";
const PROVIDER = "44444444-4444-4444-8444-444444444444";
const ACTION = "55555555-5555-4555-8555-555555555555";

beforeEach(() => {
  env.SK_PROVIDER_ENCRYPTION_KEY = HEX_KEY;
  env.TURSO_DATABASE_URL = "";
  env.TURSO_AUTH_TOKEN = "";
  registerDefaultSocialGateways();
});

type Row = Record<string, any>;

function fakeSvc(seed: Record<string, Row[]>, rpcHandler: (name: string, args: Record<string, unknown>) => unknown = () => null) {
  const tables: Record<string, Row[]> = {};
  for (const [key, rows] of Object.entries(seed)) tables[key] = rows.map(row => ({ ...row }));
  const inserts: Array<{ table: string; row: Row }> = [];
  const updates: Array<{ table: string; row: Row }> = [];
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const downloads: string[] = [];
  const from = (table: string) => {
    const rows = () => (tables[table] ??= []);
    const state: { op: string; payload?: Row | Row[]; filters: Array<(row: Row) => boolean>; orders: Array<{ column: string; ascending: boolean }>; limit: number | null; mode: "many" | "single" | "maybe" } = { op: "select", filters: [], orders: [], limit: null, mode: "many" };
    const execute = () => {
      if (state.op === "insert") {
        const list = Array.isArray(state.payload) ? state.payload : [state.payload ?? {}];
        const created = list.map(row => {
          const next = { ...row };
          if (!next.id) next.id = crypto.randomUUID();
          if (!next.created_at) next.created_at = new Date().toISOString();
          rows().push(next);
          inserts.push({ table, row: next });
          return { ...next };
        });
        return created;
      }
      if (state.op === "update") {
        const changed = rows().filter(row => state.filters.every(filter => filter(row)));
        for (const row of changed) { Object.assign(row, state.payload ?? {}); updates.push({ table, row: row }); }
        return changed.map(row => ({ ...row }));
      }
      if (state.op === "upsert") {
        const list = Array.isArray(state.payload) ? state.payload : [state.payload ?? {}];
        const saved: Row[] = [];
        for (const row of list) {
          const keyed = table === "instagram_account_status" ? (candidate: Row) => candidate.account_id === row.account_id
            : table === "instagram_consents" ? (candidate: Row) => candidate.owner_id === row.owner_id && candidate.platform === row.platform
              : (candidate: Row) => candidate.id && candidate.id === row.id;
          const existing = rows().find(keyed);
          if (existing) Object.assign(existing, row); else rows().push({ ...row });
          saved.push({ ...(existing ?? row) });
        }
        return saved;
      }
      if (state.op === "delete") {
        const removed = rows().filter(row => state.filters.every(filter => filter(row)));
        tables[table] = rows().filter(row => !state.filters.every(filter => filter(row)));
        return removed;
      }
      let result = rows().filter(row => state.filters.every(filter => filter(row)));
      for (const order of state.orders) {
        result = [...result].sort((a, b) => {
          const left = String(a[order.column] ?? ""); const right = String(b[order.column] ?? "");
          return (left < right ? -1 : left > right ? 1 : 0) * (order.ascending ? 1 : -1);
        });
      }
      if (state.limit !== null) result = result.slice(0, state.limit);
      return result.map(row => ({ ...row }));
    };
    const query: any = {
      select() { return query; },
      insert(payload: Row | Row[]) { state.op = "insert"; state.payload = payload; return query; },
      update(payload: Row) { state.op = "update"; state.payload = payload; return query; },
      upsert(payload: Row | Row[]) { state.op = "upsert"; state.payload = payload; return query; },
      delete() { state.op = "delete"; return query; },
      eq(column: string, value: unknown) { state.filters.push(row => row[column] === value); return query; }
      , in(column: string, values: unknown[]) { state.filters.push(row => values.includes(row[column])); return query; },
      is(column: string, value: unknown) { state.filters.push(row => (row[column] ?? null) === value); return query; },
      order(column: string, opts?: { ascending?: boolean }) { state.orders.push({ column, ascending: opts?.ascending !== false }); return query; },
      limit(count: number) { state.limit = count; return query; },
      maybeSingle() { state.mode = "maybe"; return query; },
      single() { state.mode = "single"; return query; },
      then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
        try {
          const result = execute();
          const data = state.mode === "many" ? result : (result[0] ?? null);
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        } catch (error) { return Promise.reject(error).then(resolve, reject); }
      },
    };
    return query;
  };
  const client = {
    from,
    rpc: async (name: string, args: Record<string, unknown>) => { rpcCalls.push({ name, args }); return { data: rpcHandler(name, args), error: null }; },
    storage: { from: () => ({ download: async (file: string) => { downloads.push(file); return { data: new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }), error: null }; }, upload: async () => ({ error: null }) }) },
  };
  return { svc: client as unknown as SupabaseClient, tables, inserts, updates, rpcCalls, downloads };
}

describe("additive social migration", () => {
  const sql = readFileSync(path.join(import.meta.dirname, "../../supabase/migrations/20261224_1500_social_instagram_assistant.sql"), "utf8");
  it("creates durable history, status, cost, entitlement and session tables additively", () => {
    for (const table of ["instagram_entitlements", "instagram_consents", "instagram_accounts", "instagram_sessions", "instagram_actions", "instagram_action_usage", "instagram_assistant_messages", "instagram_account_status", "instagram_pending_logins"]) {
      expect(sql).toMatch(new RegExp(`create table if not exists public\\.${table}`, "i"));
    }
    expect(sql).not.toMatch(/drop\s+table/i);
    expect(sql).not.toMatch(/drop\s+column/i);
    expect(sql).toContain("instagram_claim_due_actions");
    expect(sql).toContain("consume_instagram_tokens");
  });
  it("never grants session or pending-login ciphertext to client roles", () => {
    expect(sql).toMatch(/revoke all on table public\.instagram_sessions from anon, authenticated/i);
    expect(sql).toMatch(/revoke all on table public\.instagram_pending_logins from anon, authenticated/i);
    expect(sql).not.toMatch(/grant[^;]*instagram_sessions[^;]*authenticated/i);
    expect(sql).not.toMatch(/grant[^;]*instagram_pending_logins[^;]*authenticated/i);
    expect(sql).not.toMatch(/policy[^;]*instagram_sessions/i);
  });
  it("adds the per-user auto-publish switch additively and idempotently", () => {
    const autoSql = readFileSync(path.join(import.meta.dirname, "../../supabase/migrations/20261225_1200_instagram_assistant_auto_publish.sql"), "utf8");
    expect(autoSql).toMatch(/alter table public\.instagram_entitlements\s+add column if not exists assistant_auto_publish boolean not null default false/i);
    expect(autoSql).not.toMatch(/drop\s+(table|column|constraint|policy)/i);
  });
});

describe("assistant auto-publish setting", () => {
  it("defaults to off when the row, column or table is missing", async () => {
    const empty = fakeSvc({});
    expect(await loadAutoPublish(empty.svc, OWNER)).toBe(false);
    const missingColumn = fakeSvc({ instagram_entitlements: [{ owner_id: OWNER }] });
    expect(await loadAutoPublish(missingColumn.svc, OWNER)).toBe(false);
    const on = fakeSvc({ instagram_entitlements: [{ owner_id: OWNER, assistant_auto_publish: true }] });
    expect(await loadAutoPublish(on.svc, OWNER)).toBe(true);
  });
  it("saves the switch for one user and keeps other users unchanged", async () => {
    const fake = fakeSvc({ instagram_entitlements: [
      { owner_id: OWNER, assistant_auto_publish: false },
      { owner_id: "99999999-9999-4999-8999-999999999999", assistant_auto_publish: false },
    ] });
    expect(await saveAutoPublish(fake.svc, OWNER, true)).toEqual({ ok: true, autoPublish: true });
    expect(fake.tables.instagram_entitlements[0].assistant_auto_publish).toBe(true);
    expect(fake.tables.instagram_entitlements[1].assistant_auto_publish).toBe(false);
    expect(await loadAutoPublish(fake.svc, OWNER)).toBe(true);
    expect(await saveAutoPublish(fake.svc, OWNER, false)).toEqual({ ok: true, autoPublish: false });
    expect(fake.tables.instagram_entitlements[0].assistant_auto_publish).toBe(false);
  });
});

describe("subscription access with tokens", () => {
  it("locks a free member with the exact Persian message", () => {
    const state = entitlementState(null);
    expect(state.allowed).toBe(false);
    expect(state.reason).toBe("SUBSCRIPTION_REQUIRED");
    expect(state.message).toBe("این بخش برای پلن‌های اشتراکی است");
    expect(SUBSCRIPTION_REQUIRED_MESSAGE).toBe("این بخش برای پلن‌های اشتراکی است");
  });
  it("requires active status, positive tokens and an unexpired plan", () => {
    const now = Date.UTC(2026, 11, 24);
    expect(entitlementState({ status: "active", token_limit: 1000, tokens_used: 10, expires_at: null }, now).allowed).toBe(true);
    expect(entitlementState({ status: "inactive", token_limit: 1000, tokens_used: 0 }, now).allowed).toBe(false);
    expect(entitlementState({ status: "active", token_limit: 0, tokens_used: 0 }, now).allowed).toBe(false);
    const expired = entitlementState({ status: "active", token_limit: 1000, tokens_used: 0, expires_at: "2026-12-01T00:00:00Z" }, now);
    expect(expired.allowed).toBe(false);
    expect(expired.reason).toBe("EXPIRED");
    const empty = entitlementState({ status: "active", token_limit: 100, tokens_used: 100 }, now);
    expect(empty.allowed).toBe(false);
    expect(empty.reason).toBe("TOKEN_LIMIT_REACHED");
  });
  it("reads a missing table as no plan and deducts tokens through the RPC", async () => {
    const { svc, rpcCalls } = fakeSvc({}, (name, args) => name === "consume_instagram_tokens" ? { allowed: true, tokens_used: Number(args.p_tokens), token_limit: 1000, remaining: 990 } : null);
    expect((await loadSocialEntitlement(svc, OWNER)).allowed).toBe(false);
    const result = await consumeSocialTokens(svc, OWNER, 10);
    expect(result.allowed).toBe(true);
    expect(rpcCalls.find(call => call.name === "consume_instagram_tokens")?.args).toEqual({ p_owner: OWNER, p_tokens: 10 });
  });
});

describe("Tehran scheduling", () => {
  it("turns a Tehran local time into the right UTC instant", () => {
    expect(parseTehranSchedule("2026-12-25T12:00")?.toISOString()).toBe("2026-12-25T08:30:00.000Z");
    expect(parseTehranSchedule("2026-12-25T12:00:30")?.toISOString()).toBe("2026-12-25T08:30:30.000Z");
    expect(parseTehranSchedule("2026-12-25T08:30:00Z")?.toISOString()).toBe("2026-12-25T08:30:00.000Z");
    expect(parseTehranSchedule("2026-02-31T10:00")).toBeNull();
    expect(parseTehranSchedule("not a date")).toBeNull();
  });
});

describe("Instagram gateway contract (mock HTTP only)", () => {
  const creds = { sessionId: "top-secret-session", csrfToken: "csrf-1" };

  it("verifies a session and never returns the sessionid", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch = (async (url: any, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ user: { pk: 42, username: "demo_page", full_name: "Demo" } }), { status: 200 });
    }) as unknown as typeof fetch;
    const profile = await instagramGateway.verifySession(creds, mockFetch);
    expect(profile.username).toBe("demo_page");
    expect(JSON.stringify(profile)).not.toContain("top-secret-session");
    expect(String(calls[0].init?.headers && (calls[0].init?.headers as Record<string, string>).Cookie)).toContain("sessionid=top-secret-session");
  });

  it("publishes a post and a story through upload + configure with real fields", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const bodies: string[] = [];
    const mockFetch = (async (url: any, init?: RequestInit) => {
      const text = String(url);
      calls.push({ url: text, init });
      if (text.includes("rupload")) return new Response(JSON.stringify({ upload_id: "upload-1" }), { status: 200 });
      bodies.push(String(init?.body ?? ""));
      const story = text.includes("configure_to_story");
      return new Response(JSON.stringify({ media: { pk: story ? "202" : "101", code: story ? "storycode" : "postcode" } }), { status: 200 });
    }) as unknown as typeof fetch;
    const media = { bytes: new Uint8Array([1, 5, 9]), mimeType: "image/jpeg", idempotencyKey: "idem-1" };
    const post = await instagramGateway.publishPost({ credentials: creds, caption: "سلام دنیا", media, fetchImpl: mockFetch });
    expect(post.externalId).toBe("101");
    expect(post.url).toBe("https://www.instagram.com/p/postcode/");
    expect(bodies[0]).toContain("caption=");
    expect(bodies[0]).toContain("upload_id=upload-1");
    expect(JSON.stringify(post)).not.toContain("top-secret-session");
    const story = await instagramGateway.publishStory({ credentials: creds, caption: "استوری", media, fetchImpl: mockFetch });
    expect(story.externalId).toBe("202");
    expect(calls.some(call => call.url.includes("/api/v1/media/configure_to_story/"))).toBe(true);
  });

  it("maps a dead session to the exact Persian message without leaking the cookie", async () => {
    const mockFetch = (async () => new Response(JSON.stringify({ require_login: true }), { status: 401 })) as unknown as typeof fetch;
    let caught: unknown;
    try { await instagramGateway.publishPost({ credentials: creds, caption: "x", media: { bytes: new Uint8Array([1]), mimeType: "image/jpeg" }, fetchImpl: mockFetch }); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(SocialGatewayError);
    expect((caught as SocialGatewayError).code).toBe("SESSION_EXPIRED");
    expect((caught as SocialGatewayError).message).toBe("سشن تمام شده، دوباره وصل کن");
    expect(SESSION_EXPIRED_MESSAGE).toBe("سشن تمام شده، دوباره وصل کن");
    expect(JSON.stringify((caught as Error).message)).not.toContain("top-secret-session");
  });

  it("marks a lost publish response as unknown result, not a blind retry", async () => {
    let call = 0;
    const mockFetch = (async () => {
      call += 1;
      if (call === 1) return new Response(JSON.stringify({ upload_id: "u" }), { status: 200 });
      throw new Error("network down");
    }) as unknown as typeof fetch;
    let caught: unknown;
    try { await instagramGateway.publishPost({ credentials: creds, caption: "x", media: { bytes: new Uint8Array([1]), mimeType: "image/jpeg" }, fetchImpl: mockFetch }); } catch (error) { caught = error; }
    expect((caught as SocialGatewayError).code).toBe("UNKNOWN_RESULT");
    expect(call).toBe(2);
  });

  it("supports web login with session cookie and a two-factor challenge without storing a password", async () => {
    let loginCall = 0;
    const mockFetch = (async (url: any, init?: RequestInit) => {
      const text = String(url);
      if (text === "https://www.instagram.com/") return new Response("", { status: 200, headers: { "set-cookie": "csrftoken=csrf-home; Path=/" } });
      if (text.includes("/accounts/login/ajax/")) {
        loginCall += 1;
        expect(String(init?.body)).toContain("enc_password=");
        expect(String(init?.body)).not.toContain('"password"');
        if (loginCall === 1) return new Response(JSON.stringify({ authenticated: true }), { status: 200, headers: { "set-cookie": "csrftoken=c1; Path=/, sessionid=web-session; Path=/" } });
        return new Response(JSON.stringify({ message: "challenge", challenge_url: "https://www.instagram.com/challenge/123/" }), { status: 200, headers: { "set-cookie": "csrftoken=c2; Path=/" } });
      }
      if (text.includes("/challenge/123/")) return new Response(JSON.stringify({ status: "ok" }), { status: 200, headers: { "set-cookie": "sessionid=after-challenge; Path=/" } });
      return new Response(JSON.stringify({ user: { pk: 7, username: "web_user" } }), { status: 200 });
    }) as unknown as typeof fetch;
    const ok = await instagramGateway.loginWeb!("web_user", "plain-password-is-encoded", mockFetch);
    expect(ok.status).toBe("ok");
    if (ok.status === "ok") expect(ok.credentials.sessionId).toBe("web-session");
    const challenge = await instagramGateway.loginWeb!("web_user", "plain-password-is-encoded", mockFetch);
    expect(challenge.status).toBe("challenge");
    if (challenge.status === "challenge") {
      expect(challenge.pendingState).toContain("challenge/123");
      const verified = await instagramGateway.resolveChallenge!(challenge.pendingState, "123456", mockFetch);
      expect(verified.status).toBe("ok");
      if (verified.status === "ok") expect(verified.credentials.sessionId).toBe("after-challenge");
    }
  });
});

describe("publish pipeline and cron scheduling (mock gateway HTTP)", () => {
  async function seeded(actionPatch: Partial<Row> = {}) {
    const cipher = await encryptSecret(JSON.stringify({ sessionId: "pipeline-secret", csrfToken: "c" }), sessionAad(ACCOUNT, OWNER));
    const action: ActionRow = {
      id: ACTION, owner_id: OWNER, account_id: ACCOUNT, platform: "instagram", action_type: "post",
      status: "publishing", caption: "کپشن تست", media_path: `${OWNER}/instagram/${ACTION}.jpg`, media_type: "image/jpeg",
      params: {}, attempt_count: 1, ...actionPatch,
    };
    let claimAvailable = true;
    const fake = fakeSvc({
      instagram_accounts: [{ id: ACCOUNT, owner_id: OWNER, platform: "instagram", username: "demo", status: "connected", active: true }],
      instagram_sessions: [{ account_id: ACCOUNT, owner_id: OWNER, platform: "instagram", secret_cipher: cipher }],
      instagram_actions: [action],
    }, (name) => {
      if (name === "instagram_claim_due_actions") {
        if (!claimAvailable) return [];
        claimAvailable = false;
        return [{ ...fake.tables.instagram_actions[0] }];
      }
      return null;
    });
    return fake;
  }

  it("claims a due scheduled action once and publishes it via upload + configure", async () => {
    const fake = await seeded({ status: "scheduled", scheduled_at: "2026-12-24T08:00:00.000Z" });
    const urls: string[] = [];
    const mockFetch = (async (url: any) => {
      const text = String(url);
      urls.push(text);
      if (text.includes("rupload")) return new Response(JSON.stringify({ upload_id: "u-due" }), { status: 200 });
      return new Response(JSON.stringify({ media: { pk: "777", code: "due-post" } }), { status: 200 });
    }) as unknown as typeof fetch;
    const first = await runSocialScheduler(fake.svc, { gatewayFetch: mockFetch });
    expect(first.claimed).toBe(1);
    expect(first.published).toBe(1);
    expect(fake.tables.instagram_actions[0].status).toBe("published");
    expect(fake.tables.instagram_actions[0].result).toMatchObject({ externalId: "777", url: "https://www.instagram.com/p/due-post/" });
    // A second cron tick finds nothing to claim; nothing is published twice.
    const callsBefore = urls.length;
    const second = await runSocialScheduler(fake.svc, { gatewayFetch: mockFetch });
    expect(second.claimed).toBe(0);
    expect(urls.length).toBe(callsBefore);
  });

  it("publishes a scheduled story and saves the session-expired state when the session is dead", async () => {
    const storyFake = await seeded({ status: "scheduled", action_type: "story", scheduled_at: "2026-12-24T08:00:00.000Z" });
    const storyFetch = (async (url: any) => String(url).includes("rupload")
      ? new Response(JSON.stringify({ upload_id: "u-story" }), { status: 200 })
      : new Response(JSON.stringify({ media: { pk: "888", code: "st" } }), { status: 200 })) as unknown as typeof fetch;
    const storyResult = await runSocialScheduler(storyFake.svc, { gatewayFetch: storyFetch });
    expect(storyResult.published).toBe(1);
    expect(storyFake.tables.instagram_actions[0].status).toBe("published");

    const deadFake = await seeded({ status: "scheduled", action_type: "post", scheduled_at: "2026-12-24T08:00:00.000Z" });
    const deadFetch = (async () => new Response(JSON.stringify({ require_login: true }), { status: 401 })) as unknown as typeof fetch;
    const deadResult = await runSocialScheduler(deadFake.svc, { gatewayFetch: deadFetch });
    expect(deadResult.failed).toBe(1);
    expect(deadFake.tables.instagram_actions[0].status).toBe("failed");
    expect(deadFake.tables.instagram_actions[0].error).toBe("سشن تمام شده، دوباره وصل کن");
    expect(deadFake.tables.instagram_accounts[0].status).toBe("session_expired");
    expect(deadFake.tables.instagram_accounts[0].last_error).toBe("سشن تمام شده، دوباره وصل کن");
  });

  it("keeps a lost publish response as needs_review so it is not retried blindly", async () => {
    const fake = await seeded({ status: "scheduled", scheduled_at: "2026-12-24T08:00:00.000Z" });
    let call = 0;
    const mockFetch = (async () => {
      call += 1;
      if (call === 1) return new Response(JSON.stringify({ upload_id: "u" }), { status: 200 });
      throw new Error("connection dropped after send");
    }) as unknown as typeof fetch;
    const result = await runSocialScheduler(fake.svc, { gatewayFetch: mockFetch });
    expect(result.needsReview).toBe(1);
    expect(fake.tables.instagram_actions[0].status).toBe("needs_review");
    expect(String(fake.tables.instagram_actions[0].error)).toContain("نامشخص");
  });
});

describe("continuous memory and status tool", () => {
  const rows: ActionRow[] = [
    { id: "a1", owner_id: OWNER, account_id: ACCOUNT, platform: "instagram", action_type: "post", status: "published", title: "پست اول", caption: "منتشرشده", published_at: "2026-12-20T10:00:00Z", created_at: "2026-12-20T09:00:00Z" },
    { id: "a2", owner_id: OWNER, account_id: ACCOUNT, platform: "instagram", action_type: "story", status: "published", caption: "استوری", published_at: "2026-12-21T10:00:00Z", created_at: "2026-12-21T09:00:00Z" },
    { id: "a3", owner_id: OWNER, account_id: ACCOUNT, platform: "instagram", action_type: "post", status: "draft", title: "پیش‌نویس", caption: "ساخته شده", created_at: "2026-12-22T09:00:00Z" },
    { id: "a4", owner_id: OWNER, account_id: ACCOUNT, platform: "instagram", action_type: "post", status: "scheduled", caption: "فردا", scheduled_at: "2026-12-25T08:30:00Z", created_at: "2026-12-22T10:00:00Z" },
    { id: "a5", owner_id: OWNER, account_id: ACCOUNT, platform: "instagram", action_type: "post", status: "needs_review", caption: "نامعلوم", error: "نتیجه نامشخص", created_at: "2026-12-23T09:00:00Z" },
  ];
  it("gives published, unpublished, unfinished, scheduled and latest suggestions in one summary", () => {
    const summary = summarizeStatus({ account: { id: ACCOUNT, platform: "instagram", username: "demo", status: "connected" }, actions: rows, suggestions: ["می‌خواهی الان پست بگذاری؟"] });
    expect(summary.counts).toEqual({ publishedPosts: 1, publishedStories: 1, drafts: 1, unpublished: 3, unfinished: 1, scheduled: 1 });
    expect(summary.publishedPosts[0].title).toBe("پست اول");
    expect(summary.drafts[0].id).toBe("a3");
    expect(summary.scheduled[0].id).toBe("a4");
    expect(summary.unfinished[0].id).toBe("a5");
    expect(summary.latestSuggestions).toEqual(["می‌خواهی الان پست بگذاری؟"]);
    const prompt = statusForPrompt(summary);
    expect(prompt).toContain("پست اول");
    expect(prompt).toContain("a3");
    expect(prompt).toContain("می‌خواهی الان پست بگذاری؟");
  });
  it("writes the system prompt to read status first, never start from zero and not rebuild existing work", () => {
    expect(INSTAGRAM_SYSTEM_PROMPT).toContain("read_page_status");
    expect(INSTAGRAM_SYSTEM_PROMPT).toContain("اول وضعیت پیج را بخوان");
    expect(INSTAGRAM_SYSTEM_PROMPT).toContain("هیچ‌وقت از صفر شروع نکن");
    expect(INSTAGRAM_SYSTEM_PROMPT).toContain("دوباره نساز");
    expect(INSTAGRAM_SYSTEM_PROMPT).toContain("می‌خواهی الان پست بگذاری؟");
    expect(ASSISTANT_TOOLS.map(tool => tool.function.name)).toContain("read_page_status");
    expect(ASSISTANT_TOOLS.map(tool => tool.function.name)).toContain("publish_action");
    expect(ASSISTANT_TOOLS.map(tool => tool.function.name)).toContain("generate_post_image");
  });
  it("changes the publishing rules with the auto-publish switch", () => {
    const auto = buildAssistantSystemPrompt(true);
    expect(auto).toContain("انتشار خودکار توسط کاربر روشن است");
    expect(auto).toContain("publish_action");
    expect(auto).toContain("generate_post_image");
    expect(auto).toContain("دوباره تأیید نگیر");
    expect(auto).toContain("چه چیزی منتشر شد");
    const manual = buildAssistantSystemPrompt(false);
    expect(manual).toContain("انتشار خودکار خاموش است");
    expect(manual).toContain("فقط پیش‌نویس بساز");
    expect(manual).toContain("کارت پیش‌نمایش");
    expect(manual).toContain("تأیید و انتشار");
  });
  it("accounts never include secret fields", () => {
    const account = publicAccount({ id: ACCOUNT, owner_id: OWNER, platform: "instagram", username: "demo", status: "connected", active: true });
    expect(Object.keys(account ?? {})).not.toContain("secret_cipher");
    expect(Object.keys(account ?? {})).not.toContain("sessionid");
    expect(JSON.stringify(account)).not.toContain("secret");
    const normalized = normalizeConnectInput({ sessionid: " sid ", userAgent: "UA" });
    expect(normalized?.kind).toBe("sessionid");
    expect(normalized?.credentials.sessionId).toBe("sid");
    expect(normalizeConnectInput({ sessionid: "bad\nheader" })).toBeNull();
  });
});

describe("real usage/cost aggregation and model tool support", () => {
  it("aggregates text tokens and image count per action", async () => {
    const { aggregateCosts } = await import("./service");
    const actions = [{ id: "a1", title: "پست", action_type: "post", status: "published" }, { id: "a2", title: "استوری", action_type: "story", status: "draft" }];
    const report = aggregateCosts(actions, [
      { action_id: "a1", kind: "text", prompt_tokens: 100, completion_tokens: 40, total_tokens: 140, images: 0 },
      { action_id: "a1", kind: "image", prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, images: 2 },
      { action_id: "a1", kind: "text", prompt_tokens: 20, completion_tokens: 10, total_tokens: 30, images: 0 },
    ]);
    expect(report.actions[0]).toMatchObject({ textTokens: 170, promptTokens: 120, completionTokens: 50, imageCount: 2, imageCalls: 1, calls: 3 });
    expect(report.actions[1]).toMatchObject({ textTokens: 0, imageCount: 0, calls: 0 });
    expect(report.totals).toMatchObject({ textTokens: 170, imageCount: 2, calls: 3 });
  });
  it("draws an image for a draft, stores it and records one image on that action's cost", async () => {
    const fake = fakeSvc({
      instagram_actions: [{ id: ACTION, owner_id: OWNER, account_id: ACCOUNT, platform: "instagram", action_type: "post", status: "draft", title: "پست", caption: "غروب", created_at: "2026-12-24T09:00:00Z" }],
      instagram_action_usage: [],
    });
    const result = await generateActionImage(fake.svc, {
      ownerId: OWNER, actionId: ACTION, prompt: "غروب در ساحل",
      imageGenerator: async () => ({ ok: true, bytes: new Uint8Array([1, 2, 3]), mimeType: "image/jpeg", extension: "jpg", provider: "TestImage", model: "img-model" }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.mediaPath).toContain(`${OWNER}/instagram/`);
    expect(String(fake.tables.instagram_actions[0].media_path)).toContain(`${OWNER}/instagram/`);
    const usage = fake.inserts.filter(item => item.table === "instagram_action_usage").map(item => item.row);
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ action_id: ACTION, kind: "image", images: 1, provider: "TestImage", model: "img-model" });
    const report = await getActionCosts(fake.svc, OWNER, ACTION);
    expect(report.actions[0]).toMatchObject({ imageCount: 1, textTokens: 0, calls: 1 });
    // A failed image generation records nothing and leaves the draft untouched.
    const failed = await generateActionImage(fake.svc, { ownerId: OWNER, actionId: ACTION, prompt: "x", imageGenerator: async () => ({ ok: false, message: "no provider" }) });
    expect(failed.ok).toBe(false);
    expect(fake.inserts.filter(item => item.table === "instagram_action_usage")).toHaveLength(1);
  });
  it("requires the owner/admin to mark a model as tool-capable", () => {
    expect(modelSupportsTools({ tools: true })).toBe(true);
    expect(modelSupportsTools({ function_calling: "supported" })).toBe(true);
    expect(modelSupportsTools({ capabilities: ["tools"] })).toBe(true);
    expect(modelSupportsTools({ tools: false, function_calling: true })).toBe(false);
    expect(modelSupportsTools({})).toBe(false);
    expect(modelSupportsTools(null)).toBe(false);
    expect(withToolSupport({ vision: true, tools: false }, true)).toEqual({ vision: true, tools: true });
  });
  it("keeps admin session metadata redacted and never selects the cipher columns", () => {
    const source = readFileSync(path.join(import.meta.dirname, "routes.ts"), "utf8");
    const overviewSection = source.slice(source.indexOf("/api/instagram/admin/overview"), source.indexOf("/api/instagram/admin/entitlements"));
    expect(overviewSection).not.toContain("secret_cipher");
    expect(overviewSection).not.toContain("csrf_cipher");
    expect(overviewSection).not.toContain("pending_cipher");
    expect(overviewSection).toContain('"account_id,owner_id,platform,secret_kind,user_agent,created_at,updated_at"');
    expect(source).not.toMatch(/console\.(log|error)\([^)]*(sessionid|cookie|secret_cipher)/i);
  });
});

describe("assistant turn: durable memory, cost logging and first-model-only tools", () => {
  async function assistantSeed(options: { toolsOnFirst: boolean; chain?: Array<{ model: string; provider: string }>; autoPublish?: boolean } = { toolsOnFirst: true }) {
    const chainRows = (options.chain ?? [{ model: "top/tool-model", provider: PROVIDER }, { model: "lower/no-tools", provider: "66666666-6666-4666-8666-666666666666" }]).map((item, index) => ({
      sort_order: index + 1, catalog_key: item.model, provider_id: item.provider, provider_name: `P${index + 1}`, endpoint: `https://provider${index + 1}.test`,
    }));
    const sealed = await encryptSecret(JSON.stringify({ sessionId: "assistant-secret" }), providerKeyAad(KEY_ID, PROVIDER));
    const sessionCipher = await encryptSecret(JSON.stringify({ sessionId: "assistant-session", csrfToken: "csrf-1" }), sessionAad(ACCOUNT, OWNER));
    const fake = fakeSvc({
      instagram_accounts: [{ id: ACCOUNT, owner_id: OWNER, platform: "instagram", username: "demo", status: "connected", active: true }],
      instagram_sessions: [{ account_id: ACCOUNT, owner_id: OWNER, platform: "instagram", secret_cipher: sessionCipher }],
      instagram_entitlements: [{ owner_id: OWNER, plan_code: "instagram_subscription", status: "active", token_limit: 1000, tokens_used: 5, expires_at: null, assistant_auto_publish: options.autoPublish === true }],
      instagram_actions: [
        { id: "old-post", owner_id: OWNER, account_id: ACCOUNT, platform: "instagram", action_type: "post", status: "published", title: "پست قبلی", caption: "منتشرشده قبلی", published_at: "2026-12-20T10:00:00Z", created_at: "2026-12-20T09:00:00Z" },
        { id: "old-draft", owner_id: OWNER, account_id: ACCOUNT, platform: "instagram", action_type: "post", status: "draft", title: "پیش‌نویس قبلی", caption: "کپشن قبلی", created_at: "2026-12-21T09:00:00Z" },
      ],
      instagram_assistant_messages: [
        { id: "m1", owner_id: OWNER, account_id: ACCOUNT, platform: "instagram", role: "user", content: "قبلاً چه ساختیم؟", created_at: "2026-12-21T10:00:00Z" },
        { id: "m2", owner_id: OWNER, account_id: ACCOUNT, platform: "instagram", role: "assistant", content: "پیشنهاد قبلی: می‌خواهی الان پست بگذاری؟", created_at: "2026-12-21T10:01:00Z" },
      ],
      ai_models: [
        { id: "model-1", provider_connection_id: PROVIDER, catalog_key: "top/tool-model", capabilities: options.toolsOnFirst ? { tools: true } : {} },
        { id: "model-2", provider_connection_id: "66666666-6666-4666-8666-666666666666", catalog_key: "lower/no-tools", capabilities: { tools: true } },
      ],
    }, (name) => {
      if (name === "get_route_chain") return chainRows;
      if (name === "claim_provider_key") return [{ r_id: KEY_ID, r_ciphertext: sealed, r_key_version: 1, r_label: "key" }];
      if (name === "report_provider_key_result") return null;
      if (name === "consume_instagram_tokens") return { allowed: true, tokens_used: 30, token_limit: 1000, remaining: 970 };
      return null;
    });
    return fake;
  }

  const account = { id: ACCOUNT, owner_id: OWNER, platform: "instagram" as const, username: "demo", status: "connected", active: true };

  it("reads durable status/history, calls the first model with tools, runs a tool and logs real tokens", async () => {
    const fake = await assistantSeed();
    const requests: Array<{ model: string; messages: Array<{ role: string; content: string | null; name?: string }>; tools?: unknown[] }> = [];
    let turn = 0;
    const fetchImpl = (async (_url: any, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      requests.push(body);
      turn += 1;
      if (turn === 1) return new Response(JSON.stringify({ choices: [{ message: { content: "", tool_calls: [{ id: "call-1", type: "function", function: { name: "read_page_status", arguments: "{}" } }] } }], usage: { prompt_tokens: 11, completion_tokens: 4, total_tokens: 15 } }), { status: 200 });
      return new Response(JSON.stringify({ choices: [{ message: { content: "می‌خواهی الان پست بگذاری؟" } }], usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 } }), { status: 200 });
    }) as unknown as typeof fetch;
    const result = await runSocialAssistant({ svc: fake.svc, ownerId: OWNER, account, message: "الان چه کار کنیم؟", fetchImpl });
    expect(result.reply).toBe("می‌خواهی الان پست بگذاری؟");
    expect(result.model).toBe("top/tool-model");
    expect(result.usage).toEqual({ promptTokens: 23, completionTokens: 7, totalTokens: 30, calls: 2 });
    expect(requests).toHaveLength(2);
    expect(requests.every(request => request.model === "top/tool-model")).toBe(true);
    expect(requests[0].tools?.length).toBe(ASSISTANT_TOOLS.length);
    const allMessages = requests[0].messages.map(message => message.content ?? "").join("\n");
    expect(allMessages).toContain("پست قبلی");
    expect(allMessages).toContain("پیش‌نویس قبلی");
    expect(allMessages).toContain("پیشنهاد قبلی");
    expect(allMessages).toContain("اول وضعیت پیج را بخوان");
    expect(requests[1].messages.some(message => message.role === "tool")).toBe(true);
    // Durable history has user, tool-call assistant, tool result and final assistant.
    const saved = fake.tables.instagram_assistant_messages;
    expect(saved.some(row => row.role === "user" && row.content === "الان چه کار کنیم؟")).toBe(true);
    expect(saved.some(row => row.role === "tool" && row.tool_name === "read_page_status")).toBe(true);
    expect(saved.some(row => row.role === "assistant" && row.content === "می‌خواهی الان پست بگذاری؟")).toBe(true);
    // Per-page status summary is durable.
    expect(fake.tables.instagram_account_status?.[0]?.summary?.counts?.publishedPosts).toBe(1);
    // Real usage rows + token deduction.
    const usageRows = fake.inserts.filter(item => item.table === "instagram_action_usage").map(item => item.row);
    expect(usageRows).toHaveLength(2);
    expect(usageRows.reduce((sum, row) => sum + Number(row.total_tokens), 0)).toBe(30);
    expect(fake.rpcCalls.find(call => call.name === "consume_instagram_tokens")?.args).toEqual({ p_owner: OWNER, p_tokens: 30 });
    expect(JSON.stringify(result)).not.toContain("assistant-secret");
  });

  it("refuses with a clear message when the first chat model has no tool support, without falling back to a capable lower model", async () => {
    const fake = await assistantSeed({ toolsOnFirst: false });
    let fetchCalls = 0;
    const fetchImpl = (async () => { fetchCalls += 1; return new Response("{}", { status: 200 }); }) as unknown as typeof fetch;
    let caught: unknown;
    try { await runSocialAssistant({ svc: fake.svc, ownerId: OWNER, account, message: "سلام", fetchImpl }); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(AssistantError);
    expect((caught as AssistantError).code).toBe("MODEL_TOOLS_UNSUPPORTED");
    expect((caught as AssistantError).message).toContain("صدا زدن ابزار");
    expect(fetchCalls).toBe(0);
  });

  it("keeps the tool loop alive across a new turn after a model change by reading the same history/status", async () => {
    const fake = await assistantSeed();
    const fetchImpl = (async () => new Response(JSON.stringify({ choices: [{ message: { content: "ادامه از همان پیش‌نویس قبلی." } }], usage: { prompt_tokens: 8, completion_tokens: 2, total_tokens: 10 } }), { status: 200 })) as unknown as typeof fetch;
    await runSocialAssistant({ svc: fake.svc, ownerId: OWNER, account, message: "بعدش چی؟", fetchImpl });
    const secondRequest = fake.inserts.find(item => item.table === "instagram_assistant_messages" && item.row.role === "user" && item.row.content === "بعدش چی؟");
    expect(secondRequest).toBeTruthy();
    // Existing history and the earlier assistant reply stay in the table for the next model.
    const contents = fake.tables.instagram_assistant_messages.map(row => String(row.content));
    expect(contents).toContain("پیشنهاد قبلی: می‌خواهی الان پست بگذاری؟");
    expect(contents).toContain("ادامه از همان پیش‌نویس قبلی.");
    expect(fake.tables.instagram_account_status?.[0]?.summary?.drafts?.length).toBeGreaterThanOrEqual(1);
  });

  it("works without a connected page: calls the real model, runs read_page_status, and returns the safe connect message from action tools", async () => {
    const fake = await assistantSeed();
    const requests: Array<{ messages: Array<{ role: string; content: string | null; name?: string }> }> = [];
    let turn = 0;
    const fetchImpl = (async (_url: any, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body ?? "{}")));
      turn += 1;
      if (turn === 1) return new Response(JSON.stringify({ choices: [{ message: { content: "", tool_calls: [
        { id: "call-1", type: "function", function: { name: "read_page_status", arguments: "{}" } },
        { id: "call-2", type: "function", function: { name: "create_post", arguments: JSON.stringify({ caption: "تست" }) } },
      ] } }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }), { status: 200 });
      return new Response(JSON.stringify({ choices: [{ message: { content: "اول پیج را وصل کن تا بتوانم پست بسازم." } }], usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 } }), { status: 200 });
    }) as unknown as typeof fetch;
    const result = await runSocialAssistant({ svc: fake.svc, ownerId: OWNER, account: null, message: "وضعیت پیج را بخوان", fetchImpl });
    expect(result.reply).toContain("اول پیج را وصل کن");
    expect(result.usage.totalTokens).toBe(35);
    expect(requests[1].messages.some(message => message.role === "tool" && message.name === "read_page_status")).toBe(true);
    const toolMessages = fake.inserts.filter(item => item.table === "instagram_assistant_messages" && item.row.role === "tool");
    expect(toolMessages.some(item => item.row.tool_name === "read_page_status" && String(item.row.content).includes("\"account\":null"))).toBe(true);
    expect(toolMessages.some(item => item.row.tool_name === "create_post" && String(item.row.content).includes("اول پیج را وصل کن"))).toBe(true);
    expect(toolMessages.every(item => item.row.account_id === null)).toBe(true);
    expect(fake.inserts.filter(item => item.table === "instagram_action_usage").reduce((sum, item) => sum + Number(item.row.total_tokens), 0)).toBe(35);
    expect(fake.rpcCalls.find(call => call.name === "consume_instagram_tokens")?.args).toEqual({ p_owner: OWNER, p_tokens: 35 });
  });

  it("rejects publish_action and schedule_action from the model when auto-publish is off, then publishes after the user confirms", async () => {
    const fake = await assistantSeed({ toolsOnFirst: true, autoPublish: false });
    let gatewayCalls = 0;
    const mockGateway = (async (url: any) => {
      gatewayCalls += 1;
      if (String(url).includes("rupload")) return new Response(JSON.stringify({ upload_id: "u-manual" }), { status: 200 });
      return new Response(JSON.stringify({ media: { pk: "901", code: "manual-post" } }), { status: 200 });
    }) as unknown as typeof fetch;
    const requests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    let turn = 0;
    let createdActionId = "";
    const fetchImpl = (async (_url: any, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      requests.push(body);
      turn += 1;
      if (turn === 1) return new Response(JSON.stringify({ choices: [{ message: { content: "", tool_calls: [
        { id: "c1", type: "function", function: { name: "create_post", arguments: JSON.stringify({ title: "پست تست", caption: "کپشن تست", media_path: "test/media.jpg" }) } },
      ] } }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }), { status: 200 });
      if (turn === 2) {
        const toolMessages = body.messages.filter(message => message.role === "tool");
        createdActionId = String(JSON.parse(toolMessages[toolMessages.length - 1].content).action_id ?? "");
        return new Response(JSON.stringify({ choices: [{ message: { content: "", tool_calls: [
          { id: "c2", type: "function", function: { name: "publish_action", arguments: JSON.stringify({ action_id: createdActionId }) } },
          { id: "c3", type: "function", function: { name: "schedule_action", arguments: JSON.stringify({ action_id: createdActionId, scheduled_at: "2026-12-26T10:00" }) } },
        ] } }], usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 } }), { status: 200 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: "پیش‌نویس ساخته شد؛ برای انتشار تأیید کن." } }], usage: { prompt_tokens: 14, completion_tokens: 6, total_tokens: 20 } }), { status: 200 });
    }) as unknown as typeof fetch;
    const result = await runSocialAssistant({ svc: fake.svc, ownerId: OWNER, account, message: "یک پست بساز و منتشر کن", fetchImpl, gatewayFetch: mockGateway });
    expect(result.autoPublish).toBe(false);
    expect(result.reply).toContain("تأیید");
    const systemPrompt = requests[0].messages.find(message => String(message.content).includes("انتشار خودکار"))?.content ?? "";
    expect(systemPrompt).toContain("انتشار خودکار خاموش است");
    expect(systemPrompt).toContain("کارت پیش‌نمایش");
    expect(createdActionId).toBeTruthy();
    expect(result.actionId).toBe(createdActionId);
    expect(gatewayCalls).toBe(0);
    const draft = fake.tables.instagram_actions.find(row => row.id === createdActionId);
    expect(draft?.status).toBe("draft");
    expect(draft?.scheduled_at ?? null).toBeNull();
    const toolRows = fake.inserts.filter(item => item.table === "instagram_assistant_messages" && item.row.role === "tool");
    for (const name of ["publish_action", "schedule_action"]) {
      const row = toolRows.find(item => item.row.tool_name === name);
      expect(String(row?.row.content)).toContain(AUTO_PUBLISH_CONFIRM_MESSAGE);
      expect(row?.row.tool_payload).toMatchObject({ code: "USER_CONFIRMATION_REQUIRED" });
    }
    expect(result.toolCalls.some(call => call.name === "publish_action" && call.ok === false)).toBe(true);
    // The user confirms the preview card: the server publishes the same draft.
    const confirmed = await publishActionNow(fake.svc, OWNER, createdActionId, { gatewayFetch: mockGateway });
    expect(confirmed.ok).toBe(true);
    if (confirmed.ok) expect(confirmed.outcome.status).toBe("published");
    expect(gatewayCalls).toBeGreaterThan(0);
    expect(fake.tables.instagram_actions.find(row => row.id === createdActionId)?.status).toBe("published");
  });

  it("publishes directly when auto-publish is on", async () => {
    const fake = await assistantSeed({ toolsOnFirst: true, autoPublish: true });
    let gatewayCalls = 0;
    const mockGateway = (async (url: any) => {
      gatewayCalls += 1;
      if (String(url).includes("rupload")) return new Response(JSON.stringify({ upload_id: "u-auto" }), { status: 200 });
      return new Response(JSON.stringify({ media: { pk: "902", code: "auto-post" } }), { status: 200 });
    }) as unknown as typeof fetch;
    const requests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    let turn = 0;
    let createdActionId = "";
    const fetchImpl = (async (_url: any, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      requests.push(body);
      turn += 1;
      if (turn === 1) return new Response(JSON.stringify({ choices: [{ message: { content: "", tool_calls: [
        { id: "c1", type: "function", function: { name: "create_post", arguments: JSON.stringify({ title: "پست خودکار", caption: "کپشن خودکار", media_path: "test/auto.jpg" }) } },
      ] } }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }), { status: 200 });
      if (turn === 2) {
        const toolMessages = body.messages.filter(message => message.role === "tool");
        createdActionId = String(JSON.parse(toolMessages[toolMessages.length - 1].content).action_id ?? "");
        return new Response(JSON.stringify({ choices: [{ message: { content: "", tool_calls: [
          { id: "c2", type: "function", function: { name: "publish_action", arguments: JSON.stringify({ action_id: createdActionId }) } },
        ] } }], usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 } }), { status: 200 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: "پست «پست خودکار» منتشر شد." } }], usage: { prompt_tokens: 14, completion_tokens: 6, total_tokens: 20 } }), { status: 200 });
    }) as unknown as typeof fetch;
    const result = await runSocialAssistant({ svc: fake.svc, ownerId: OWNER, account, message: "یک پست بساز و منتشر کن", fetchImpl, gatewayFetch: mockGateway });
    expect(result.autoPublish).toBe(true);
    const systemPrompt = requests[0].messages.find(message => String(message.content).includes("انتشار خودکار"))?.content ?? "";
    expect(systemPrompt).toContain("انتشار خودکار توسط کاربر روشن است");
    expect(systemPrompt).toContain("دوباره تأیید نگیر");
    expect(createdActionId).toBeTruthy();
    const action = fake.tables.instagram_actions.find(row => row.id === createdActionId);
    expect(action?.status).toBe("published");
    expect(action?.published_at).toBeTruthy();
    expect(gatewayCalls).toBeGreaterThan(0);
    expect(result.toolCalls.some(call => call.name === "publish_action" && call.ok)).toBe(true);
    const publishRow = fake.inserts.filter(item => item.table === "instagram_assistant_messages" && item.row.tool_name === "publish_action").at(-1);
    expect(String(publishRow?.row.content)).toContain("\"ok\":true");
  });

  it("never calls a lower model when the first model's provider fails", async () => {
    const fake = await assistantSeed();
    let claimCalls = 0;
    fake.svc.rpc = (async (name: string, args: Record<string, unknown>) => {
      fake.rpcCalls.push({ name, args });
      if (name === "get_route_chain") return { data: [{ sort_order: 1, catalog_key: "top/tool-model", provider_id: PROVIDER, provider_name: "P1", endpoint: "https://provider1.test" }, { sort_order: 2, catalog_key: "lower/no-tools", provider_id: "66666666-6666-4666-8666-666666666666", provider_name: "P2", endpoint: "https://provider2.test" }], error: null };
      if (name === "claim_provider_key") { claimCalls += 1; if (claimCalls > 1) return { data: [], error: null }; const sealed = await encryptSecret(JSON.stringify({}), providerKeyAad(KEY_ID, PROVIDER)); return { data: [{ r_id: KEY_ID, r_ciphertext: sealed, r_key_version: 1, r_label: "key" }], error: null }; }
      if (name === "consume_instagram_tokens") return { data: { allowed: true }, error: null };
      return { data: null, error: null };
    }) as SupabaseClient["rpc"];
    const models: string[] = [];
    const fetchImpl = (async (_url: any, init?: RequestInit) => {
      models.push(JSON.parse(String(init?.body ?? "{}")).model);
      return new Response(JSON.stringify({ error: { message: "server down" } }), { status: 500 });
    }) as unknown as typeof fetch;
    let caught: unknown;
    try { await runSocialAssistant({ svc: fake.svc, ownerId: OWNER, account, message: "سلام", fetchImpl }); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(AssistantError);
    expect(models).toEqual(["top/tool-model"]);
    expect(models).not.toContain("lower/no-tools");
  });
});
