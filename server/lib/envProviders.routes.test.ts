import { beforeEach, describe, expect, it, vi } from "vitest";
import { bindEnv } from "../env";

const fake = vi.hoisted(() => ({ userId: "11111111-1111-4111-8111-111111111111" }));

vi.mock("./api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api")>();
  return {
    ...actual,
    requireAdmin: async () => ({ user: { id: fake.userId, email: "owner@test" }, client: {} }),
    requireMember: async () => ({ user: { id: fake.userId }, client: {} }),
  };
});

import { Hono } from "hono";
import type { AppEnv } from "../env";
import { ApiError } from "./api";
import { registerEnvProviderRoutes, type ExaSearchResult } from "./envProviders";

const app = new Hono<AppEnv>();
app.onError((error, c) => {
  if (error instanceof ApiError) {
    return c.json({ error: error.code, ...error.extra }, error.status as 400);
  }
  return c.json({ error: "INTERNAL" }, 500);
});

let searchResult: ExaSearchResult = { ok: true, query: "تست", results: [{ title: "SK", url: "https://skteam.ir", text: "متن", publishedDate: null }] };
const searchSpy = vi.fn(async (input: { query: string; numResults?: number }): Promise<ExaSearchResult> => ({ ...searchResult, query: input.query } as ExaSearchResult));
registerEnvProviderRoutes(app, searchSpy);

describe("env provider routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    searchResult = { ok: true, query: "تست", results: [{ title: "SK", url: "https://skteam.ir", text: "متن", publishedDate: null }] };
    bindEnv({ GROQ_API_KEY: "", EXA_API_KEY: "" });
  });

  it("searches the web through the authenticated route and returns Exa results", async () => {
    const response = await app.request("/api/v1/web/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "قیمت طلا", numResults: 2 }),
    });
    expect(response.status).toBe(200);
    expect(searchSpy).toHaveBeenCalledWith({ query: "قیمت طلا", numResults: 2 });
    const body = (await response.json()) as { provider: string; query: string; results: Array<{ url: string }> };
    expect(body.provider).toBe("exa");
    expect(body.query).toBe("قیمت طلا");
    expect(body.results[0].url).toBe("https://skteam.ir");

    const empty = await app.request("/api/v1/web/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "  " }),
    });
    expect(empty.status).toBe(400);
    expect(((await empty.json()) as { message: string }).message).toContain("خالی");
    expect(searchSpy).toHaveBeenCalledTimes(1);
  });

  it("turns an Exa failure into a clear Persian API error, never an empty or English one", async () => {
    searchResult = { ok: false, code: "EXA_QUOTA", status: 429, errorFa: "سهمیهٔ جست‌وجوی وب Exa تمام شده است." };
    const response = await app.request("/api/v1/web/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "خبر" }),
    });
    expect(response.status).toBe(429);
    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe("EXA_QUOTA");
    expect(body.message).toContain("سهمیه");
    expect(body.message).toContain("Exa");

    searchResult = { ok: false, code: "EXA_MISSING_KEY", status: 503, errorFa: "کلید EXA_API_KEY ثبت نشده است." };
    const missing = await app.request("/api/v1/web/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "خبر" }),
    });
    expect(missing.status).toBe(503);
    expect(((await missing.json()) as { message: string }).message).toContain("EXA_API_KEY");
  });

  it("lists the env providers and probes them for real when probe=1 is set", async () => {
    bindEnv({ GROQ_API_KEY: "gsk_unit_secret_123456", EXA_API_KEY: "exa_unit_secret_123456", GROQ_API_URL: "", GROQ_CHAT_MODEL: "", GROQ_TRANSCRIBE_MODEL: "" });
    const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("groq.com")) {
        return new Response(JSON.stringify({ data: [{ id: "llama-3.3-70b-versatile" }, { id: "whisper-large-v3-turbo" }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ results: [{ title: "SK", url: "https://skteam.ir", text: "ok" }] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchStub);
    try {
      const withoutProbe = await app.request("/api/admin/providers/env");
      expect(withoutProbe.status).toBe(200);
      const plain = (await withoutProbe.json()) as { providers: Array<{ id: string; configured: boolean; probe?: unknown }> };
      expect(plain.providers.map(row => row.id)).toEqual(["env:groq", "env:exa"]);
      expect(plain.providers.every(row => row.configured)).toBe(true);
      expect(plain.providers.every(row => row.probe === undefined)).toBe(true);
      expect(fetchStub).not.toHaveBeenCalled();
      expect(JSON.stringify(plain)).not.toContain("gsk_unit_secret_123456");
      expect(JSON.stringify(plain)).not.toContain("exa_unit_secret_123456");

      const probed = await app.request("/api/admin/providers/env?probe=1");
      expect(probed.status).toBe(200);
      const body = (await probed.json()) as { providers: Array<{ id: string; probe?: { status: string; chatModel?: string; resultCount?: number } }> };
      const groq = body.providers.find(row => row.id === "env:groq")!;
      const exa = body.providers.find(row => row.id === "env:exa")!;
      expect(groq.probe?.status).toBe("ok");
      expect(groq.probe?.chatModel).toBe("llama-3.3-70b-versatile");
      expect(exa.probe?.status).toBe("ok");
      expect(exa.probe?.resultCount).toBe(1);
      expect(fetchStub).toHaveBeenCalled();
      expect(JSON.stringify(body)).not.toContain("gsk_unit_secret_123456");
      expect(JSON.stringify(body)).not.toContain("exa_unit_secret_123456");
    } finally {
      vi.unstubAllGlobals();
      bindEnv({ GROQ_API_KEY: "", EXA_API_KEY: "" });
    }
  });
});
