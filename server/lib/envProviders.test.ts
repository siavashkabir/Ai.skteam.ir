import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { bindEnv } from "../env";
import {
  claimEnvProviderKey,
  envProviderInfos,
  envProviderKey,
  envTranscribeTarget,
  exaSearch,
  groqApiKey,
  groqChatModel,
  groqEndpoint,
  groqTranscribeModel,
  pickGroqModels,
  probeExa,
  probeGroq,
  resetEnvProviderCache,
  withEnvChatTarget,
} from "./envProviders";
import type { Target } from "./providers";

const GROQ_KEY = "gsk_test_secret_key_1234567890";
const EXA_KEY = "exa_test_secret_key_1234567890";

function setKeys(groq: string, exa: string) {
  bindEnv({ GROQ_API_KEY: groq, EXA_API_KEY: exa, GROQ_API_URL: "", GROQ_CHAT_MODEL: "", GROQ_TRANSCRIBE_MODEL: "" });
  if (groq) process.env.GROQ_API_KEY = groq; else delete process.env.GROQ_API_KEY;
  if (exa) process.env.EXA_API_KEY = exa; else delete process.env.EXA_API_KEY;
}

const CHAIN: Target[] = [
  { providerId: "p1", provider: "openai", endpoint: "https://api.openai.com/v1", model: "gpt-x" },
];

function jsonFetch(body: unknown, status = 200, capture?: Array<{ url: string; init?: RequestInit }>): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    capture?.push({ url: String(input), init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

describe("Groq env provider", () => {
  beforeEach(() => {
    resetEnvProviderCache();
    setKeys("", "");
  });
  afterEach(() => {
    resetEnvProviderCache();
    setKeys("", "");
  });

  it("reads the Worker secret and appends Groq as the last chat fallback only when the key exists", () => {
    expect(groqApiKey()).toBe("");
    expect(withEnvChatTarget(CHAIN)).toEqual(CHAIN);
    expect(claimEnvProviderKey("env:groq", [])).toBeNull();
    expect(envTranscribeTarget()).toBeNull();

    setKeys(GROQ_KEY, "");
    expect(groqApiKey()).toBe(GROQ_KEY);
    expect(groqEndpoint()).toBe("https://api.groq.com/openai/v1");
    const chain = withEnvChatTarget(CHAIN);
    expect(chain).toHaveLength(2);
    expect(chain[0]).toEqual(CHAIN[0]);
    expect(chain[1]).toEqual({ providerId: "env:groq", provider: "groq", endpoint: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" });
    // Appending twice never duplicates the env provider.
    expect(withEnvChatTarget(chain)).toHaveLength(2);

    const claim = claimEnvProviderKey("env:groq", []);
    expect(claim).toEqual({ id: "env:groq", ciphertext: "", keyVersion: 0, label: "__env_groq__" });
    expect(JSON.stringify(claim)).not.toContain(GROQ_KEY);
    expect(claimEnvProviderKey("env:groq", ["env:groq"])).toBeNull();
    expect(envProviderKey("env:groq")).toBe(GROQ_KEY);
    expect(envProviderKey("p1")).toBeNull();
    expect(envTranscribeTarget()).toEqual({ providerId: "env:groq", endpoint: "https://api.groq.com/openai/v1", model: "whisper-large-v3-turbo" });
  });

  it("picks a usable chat model and Whisper from the real model list", () => {
    expect(pickGroqModels(["whisper-large-v3", "llama-3.1-8b-instant", "llama-3.3-70b-versatile"])).toEqual({
      chatModel: "llama-3.3-70b-versatile",
      transcribeModel: "whisper-large-v3",
    });
    expect(pickGroqModels(["openai/gpt-oss-120b", "whisper-large-v3-turbo"]).chatModel).toBe("openai/gpt-oss-120b");
    expect(pickGroqModels([])).toEqual({ chatModel: null, transcribeModel: null });
  });

  it("probes /models with the key, caches the chosen models, and reports clear Persian key errors", async () => {
    setKeys(GROQ_KEY, "");
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const ok = await probeGroq(jsonFetch({ data: [{ id: "llama-3.3-70b-versatile" }, { id: "openai/gpt-oss-20b" }, { id: "whisper-large-v3-turbo" }] }, 200, calls));
    expect(ok.status).toBe("ok");
    expect(ok.errorFa).toBeNull();
    expect(ok.modelCount).toBe(3);
    expect(ok.chatModel).toBe("llama-3.3-70b-versatile");
    expect(ok.transcribeModel).toBe("whisper-large-v3-turbo");
    expect(calls[0].url).toBe("https://api.groq.com/openai/v1/models");
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${GROQ_KEY}`);
    expect(groqChatModel()).toBe("llama-3.3-70b-versatile");
    expect(groqTranscribeModel()).toBe("whisper-large-v3-turbo");
    expect(JSON.stringify(ok)).not.toContain(GROQ_KEY);

    const unauthorized = await probeGroq(jsonFetch({ error: "invalid" }, 401));
    expect(unauthorized.status).toBe("error");
    expect(unauthorized.errorFa).toContain("GROQ_API_KEY");
    expect(unauthorized.errorFa).toContain("401");

    const quota = await probeGroq(jsonFetch({ error: "rate" }, 429));
    expect(quota.status).toBe("quota");
    expect(quota.errorFa).toContain("سهمیه");

    setKeys("", "");
    const missing = await probeGroq(jsonFetch({}, 200));
    expect(missing.status).toBe("missing_key");
    expect(missing.errorFa).toContain("GROQ_API_KEY");

    setKeys(GROQ_KEY, "");
    const network = await probeGroq((async () => { throw new Error("connect ECONNREFUSED"); }) as typeof fetch);
    expect(network.status).toBe("error");
    expect(network.errorFa).toContain("ارتباط با Groq");
  });
});

describe("Exa web search provider", () => {
  beforeEach(() => {
    resetEnvProviderCache();
    setKeys("", "");
  });
  afterEach(() => {
    setKeys("", "");
  });

  it("posts to api.exa.ai/search with x-api-key and parses title, url and text", async () => {
    setKeys(GROQ_KEY, EXA_KEY);
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = jsonFetch({
      results: [
        { title: "SK Team", url: "https://skteam.ir", text: "متن نمونه", publishedDate: "2026-01-01" },
        { title: "Second", url: "https://example.com", contents: { text: "از contents" } },
        { title: "No URL" },
      ],
    }, 200, calls);
    const result = await exaSearch({ query: "SK Team", numResults: 3 }, { fetchImpl });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.results).toHaveLength(2);
    expect(result.results[0]).toEqual({ title: "SK Team", url: "https://skteam.ir", text: "متن نمونه", publishedDate: "2026-01-01" });
    expect(result.results[1].text).toBe("از contents");
    expect(calls[0].url).toBe("https://api.exa.ai/search");
    expect(calls[0].init?.method).toBe("POST");
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe(EXA_KEY);
    const body = JSON.parse(String(calls[0].init?.body)) as { query: string; numResults: number; contents: unknown };
    expect(body.query).toBe("SK Team");
    expect(body.numResults).toBe(3);
    expect(body.contents).toBeTruthy();
  });

  it("returns clear Persian errors for missing key, bad key, quota, server error and network failure", async () => {
    const noKey = await exaSearch({ query: "test" });
    expect(noKey).toMatchObject({ ok: false, code: "EXA_MISSING_KEY", status: 503 });
    if (!noKey.ok) expect(noKey.errorFa).toContain("EXA_API_KEY");

    setKeys("", EXA_KEY);
    const unauthorized = await exaSearch({ query: "test" }, { fetchImpl: jsonFetch({}, 401) });
    if (!unauthorized.ok) {
      expect(unauthorized.code).toBe("EXA_REQUEST_FAILED");
      expect(unauthorized.errorFa).toContain("EXA_API_KEY");
      expect(unauthorized.errorFa).toContain("401");
    }
    const quota = await exaSearch({ query: "test" }, { fetchImpl: jsonFetch({}, 429) });
    if (!quota.ok) {
      expect(quota.code).toBe("EXA_QUOTA");
      expect(quota.status).toBe(429);
      expect(quota.errorFa).toContain("سهمیه");
    }
    const server = await exaSearch({ query: "test" }, { fetchImpl: jsonFetch({}, 500) });
    if (!server.ok) expect(server.errorFa).toContain("HTTP 500");
    const network = await exaSearch({ query: "test" }, { fetchImpl: (async () => { throw new Error("down"); }) as typeof fetch });
    if (!network.ok) expect(network.errorFa).toContain("ارتباط با Exa");
    const empty = await exaSearch({ query: "   " }, { fetchImpl: jsonFetch({ results: [] }) });
    if (!empty.ok) expect(empty.errorFa).toContain("خالی");
  });

  it("probes Exa and lists both env providers without ever exposing key values", async () => {
    setKeys(GROQ_KEY, EXA_KEY);
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("groq.com")) return new Response(JSON.stringify({ data: [{ id: "llama-3.3-70b-versatile" }, { id: "whisper-large-v3-turbo" }] }), { status: 200 });
      return new Response(JSON.stringify({ results: [{ title: "SK", url: "https://skteam.ir", text: "ok" }] }), { status: 200 });
    }) as typeof fetch;
    const infos = await envProviderInfos({ probe: true, fetchImpl });
    expect(infos.map(row => row.id)).toEqual(["env:groq", "env:exa"]);
    const groq = infos.find(row => row.id === "env:groq")!;
    const exa = infos.find(row => row.id === "env:exa")!;
    expect(groq.configured).toBe(true);
    expect(groq.capabilities).toEqual(["chat", "transcription"]);
    expect(groq.probe?.status).toBe("ok");
    expect(groq.transcribeModel).toBe("whisper-large-v3-turbo");
    expect(exa.configured).toBe(true);
    expect(exa.capabilities).toEqual(["web_search"]);
    expect(exa.probe?.status).toBe("ok");
    expect(exa.probe?.resultCount).toBe(1);
    expect(JSON.stringify(infos)).not.toContain(GROQ_KEY);
    expect(JSON.stringify(infos)).not.toContain(EXA_KEY);

    setKeys("", EXA_KEY);
    const noGroq = await probeGroq(jsonFetch({}));
    expect(noGroq.status).toBe("missing_key");
    const exaOk = await probeExa(jsonFetch({ results: [{ url: "https://x.test", title: "X" }] }));
    expect(exaOk.status).toBe("ok");
    expect(exaOk.resultCount).toBe(1);
  });
});
