import { describe, expect, it } from "vitest";
import { app } from "./worker";

const BACKUP_ORIGIN = "https://ai-skteam-backup.onrender.com";

describe("backup door CORS", () => {
  it("lets the Render backup page read /api/health from Cloudflare", async () => {
    const response = await app.request("https://ai.skteam.ir/api/health", {
      headers: { origin: BACKUP_ORIGIN },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(BACKUP_ORIGIN);
    const body = await response.json() as { status?: string };
    expect(body.status).toBe("ok");
  });

  it("allows the preflight for that origin", async () => {
    const response = await app.request("https://ai.skteam.ir/api/health", {
      method: "OPTIONS",
      headers: { origin: BACKUP_ORIGIN, "access-control-request-method": "GET" },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(BACKUP_ORIGIN);
  });

  it("does not allow an unknown origin", async () => {
    const response = await app.request("https://ai.skteam.ir/api/health", {
      headers: { origin: "https://evil.example" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
});
