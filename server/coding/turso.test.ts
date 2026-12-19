import { describe, expect, it } from "vitest";
import { normalizeTursoUrl, ownedTursoRow, tursoCreateProbe, tursoPublicState, tursoTest } from "./turso";

function fakeFetch(handler: (url: string, init?: RequestInit) => { status?: number; body?: unknown }) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const { status = 200, body = { results: [{ type: "ok", response: { type: "execute", result: { rows: [] } } }] } } = handler(url, init);
    return new Response(JSON.stringify(body), { status });
  };
  return { fetcher, calls };
}

describe("turso url", () => {
  it("turns libsql into https and rejects junk", () => {
    expect(normalizeTursoUrl("libsql://demo-sia.turso.io")).toBe("https://demo-sia.turso.io");
    expect(normalizeTursoUrl("https://demo-sia.turso.io/")).toBe("https://demo-sia.turso.io");
    expect(normalizeTursoUrl("not a url")).toBe("");
    expect(normalizeTursoUrl("http://insecure.example.com")).toBe("");
  });
});

describe("connection test", () => {
  it("sends one small select with the member token", async () => {
    const { fetcher, calls } = fakeFetch(() => ({ body: { results: [{ type: "ok", response: { type: "execute", result: { rows: [[1]] } } }] } }));
    const result = await tursoTest(fetcher, { url: "libsql://demo-sia.turso.io", token: "tok_sia" });
    expect(result.ok).toBe(true);
    expect(calls[0].url).toBe("https://demo-sia.turso.io/v2/pipeline");
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe("Bearer tok_sia");
    expect(JSON.parse(String(calls[0].init?.body)).requests[0].stmt.sql).toBe("select 1 as ok");
  });

  it("reports a bad token as an error", async () => {
    const { fetcher } = fakeFetch(() => ({ status: 401, body: { results: [{ type: "error", error: { message: "Unauthorized" } }] } }));
    const result = await tursoTest(fetcher, { url: "https://demo-sia.turso.io", token: "bad" });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Unauthorized");
  });
});

describe("probe table", () => {
  it("creates _sk_probe and adds one row", async () => {
    const { fetcher, calls } = fakeFetch(() => ({ body: { results: [{ type: "ok", response: { type: "execute", result: { rows: [[1]] } } }] } }));
    const result = await tursoCreateProbe(fetcher, { url: "https://demo-sia.turso.io", token: "tok" });
    expect(result.ok).toBe(true);
    const statements = JSON.parse(String(calls[0].init?.body)).requests.map((request: { stmt: { sql: string } }) => request.stmt.sql);
    expect(statements[0]).toContain("create table if not exists _sk_probe");
    expect(statements[1]).toContain("insert into _sk_probe");
  });
});

describe("data separation", () => {
  const rowA = { owner_id: "member-a", url: "https://a.turso.io", token_end: "aaaa" };
  const rowB = { owner_id: "member-b", url: "https://b.turso.io", token_end: "bbbb" };

  it("member A cannot use member B's row", () => {
    expect(ownedTursoRow(rowA, "member-a")).toBe(rowA);
    expect(ownedTursoRow(rowB, "member-a")).toBeNull();
    expect(ownedTursoRow(null, "member-a")).toBeNull();
  });

  it("a stranger's token on A's database is refused by Turso", async () => {
    const { fetcher } = fakeFetch((url, init) => {
      const auth = (init?.headers as Record<string, string>).Authorization;
      if (url.startsWith("https://a.turso.io") && auth !== "Bearer tok_a") return { status: 401, body: { results: [{ type: "error", error: { message: "Unauthorized" } }] } };
      return { body: { results: [{ type: "ok", response: { type: "execute", result: { rows: [[1]] } } }] } };
    });
    expect((await tursoTest(fetcher, { url: rowA.url, token: "tok_a" })).ok).toBe(true);
    expect((await tursoTest(fetcher, { url: rowA.url, token: "tok_b" })).ok).toBe(false);
  });

  it("the public state shows only the end of the token", () => {
    const state = tursoPublicState({ ...rowA, last_tested_at: "2026-12-13T10:00:00Z", status: "active" });
    expect(state).toEqual({ connected: true, url: "https://a.turso.io", tokenEnd: "aaaa", status: "active", lastTestedAt: "2026-12-13T10:00:00Z", reason: null, detail: null });
    expect(JSON.stringify(state)).not.toContain("tok_");
  });

  it("says plainly that Turso is not connected with a reason instead of faking a green state", () => {
    const empty = tursoPublicState(null);
    expect(empty.connected).toBe(false);
    expect(empty.reason).toBe("NOT_CONNECTED");
    expect(empty.detail).toContain("Turso وصل نیست");
    expect(empty.detail).toContain("هنوز پایگاه و توکنی");

    const broken = tursoPublicState({ ...rowA, last_tested_at: null, status: "error", last_error: "Unauthorized" });
    expect(broken.connected).toBe(false);
    expect(broken.reason).toBe("LAST_TEST_FAILED");
    expect(broken.detail).toContain("Unauthorized");
    expect(broken.url).toBe("https://a.turso.io");

    const unreadable = tursoPublicState(null, { readError: "permission denied" });
    expect(unreadable.reason).toBe("READ_FAILED");
    expect(unreadable.detail).toContain("permission denied");
  });
});
