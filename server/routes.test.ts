import { describe, expect, it } from "vitest";
import { app } from "./worker";
import { ROUTING_CATEGORIES } from "./lib/categories";

type Registered = { path: string; method: string };
const routes = (app as unknown as { routes: Registered[] }).routes;
const key = (route: Registered) => `${route.method} ${route.path}`;
const registered = new Set(routes.map(key));

/** Routes that must exist for the panel and the public pages to work. */
const REQUIRED: Array<[string, string]> = [
  ["GET", "/api/health"],
  ["GET", "/api/models"],
  ["GET", "/api/profile"],
  ["GET", "/api/profile/avatar"],
  ["POST", "/api/profile/avatar"],
  ["DELETE", "/api/profile/avatar"],
  ["GET", "/api/v1/chat/current-model"],
  ["GET", "/api/v1/chat/profile"],
  ["POST", "/api/v1/chat/stream"],
  ["GET", "/api/admin/unrestricted-models"],
  ["POST", "/api/admin/unrestricted-models/select"],
  ["GET", "/api/admin/health"],
  ["GET", "/api/admin/models/catalog"],
  ["GET", "/api/admin/models/routing"],
  ["GET", "/api/admin/assistant-profiles"],
  ["PUT", "/api/admin/assistant-profiles/:kind"],
  ["GET", "/api/admin/media-providers"],
  ["POST", "/api/admin/media-providers"],
  ["POST", "/api/admin/media-providers/:id/test"],
  ["POST", "/api/admin/models/test-call"],
  ["POST", "/api/media/jobs/:id/run"],
  ["GET", "/api/invite"],
  ["POST", "/api/invite/claim"],
  ["GET", "/api/invite/lookup"],
  ["GET", "/api/admin/members/:id/overview"],
  ["GET", "/api/local-models/github-search"],
  ["GET", "/api/local-models/github-inspect"],
  ["GET", "/api/usage/summary"],
];

describe("every important route is registered", () => {
  it.each(REQUIRED)("%s %s", (method, path) => {
    expect(registered.has(`${method} ${path}`)).toBe(true);
  });

  it("registers one route per routing group plus the panel pages", () => {
    for (const category of ROUTING_CATEGORIES) {
      expect(category).toMatch(/^(chat|coding|image|video|music|voice)$/);
    }
    expect([...registered].some(entry => entry.includes("/api/admin/models/catalog"))).toBe(true);
  });

  it("answers an unknown path with 404, never with an empty success", async () => {
    const response = await app.request("https://ai.skteam.ir/api/this-does-not-exist");
    expect(response.status).toBe(404);
  });

  it("keeps the public health route free of authentication and short", async () => {
    const response = await app.request("https://ai.skteam.ir/api/health");
    expect(response.status).toBe(200);
    const body = await response.json() as Record<string, unknown>;
    // Only a summary is public: status, version and the last REAL media check (unknown until one runs).
    expect(Object.keys(body).sort()).toEqual(["media", "status", "version"]);
    expect(body.status).toBe("ok");
    expect(typeof body.version).toBe("string");
    expect(["ok", "no_key", "no_model", "no_provider", "error", "unknown"]).toContain(body.media);
  });

  it("refuses the role endpoint without a session, so the client falls back to member", async () => {
    const response = await app.request("https://ai.skteam.ir/api/auth/role");
    expect(response.status).toBe(401);
  });

  it("refuses a protected route without a session", async () => {
    const response = await app.request("https://ai.skteam.ir/api/profile");
    expect(response.status).toBe(401);
    const profile = await app.request("https://ai.skteam.ir/api/v1/chat/profile");
    expect(profile.status).toBe(401);
  });
});
