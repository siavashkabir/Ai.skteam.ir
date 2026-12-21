import { describe, expect, it } from "vitest";
import {
  MEMBER_MEDIA_SETUP_FA,
  memberMediaEvent,
  memberMediaJob,
  memberOutputMetadata,
  memberReadiness,
} from "./mediaReadiness";

describe("member media privacy", () => {
  it("removes provider, model and adapter from a ready member payload", () => {
    const full = {
      ready: true,
      reason: null,
      hint: null,
      provider: "Workers AI",
      providerId: "cf",
      model: "@cf/black-forest-labs/flux-1-schnell",
      adapter: "workers-ai",
    };
    expect(memberReadiness(full)).toEqual({ ready: true, reason: null, hint: null });
  });

  it("hides model names inside a not-ready hint", () => {
    const out = memberReadiness({
      ready: false,
      reason: "NO_IMAGE_EDIT_MODEL",
      hint: "مدل Cloudflare flux-2-klein-4b را روشن کن",
    });
    expect(out.hint).toBe(MEMBER_MEDIA_SETUP_FA);
    expect(JSON.stringify(out)).not.toContain("Cloudflare");
    expect(JSON.stringify(out)).not.toContain("flux");
  });

  it("keeps the provider-free hint for members when no provider is enabled", () => {
    const out = memberReadiness({ ready: false, reason: "NO_MEDIA_PROVIDER", hint: "به مدیر بگو" });
    expect(out.hint).toBe("به مدیر بگو");
  });

  it("strips provider metadata and raw job errors for members only", () => {
    expect(memberOutputMetadata({ provider: "Cloudflare Workers AI", adapter: "workers-ai", width: 512 }, false)).toEqual({ width: 512 });
    expect(memberOutputMetadata({ provider: "Cloudflare Workers AI", adapter: "workers-ai" }, true)).toEqual({ provider: "Cloudflare Workers AI", adapter: "workers-ai" });
    expect(memberMediaJob({ id: "1", error: "PROVIDER 401: raw key sk-xxx" }, false)).toEqual({ id: "1", error: "MEDIA_FAILED" });
    expect(memberMediaJob({ id: "1", error: "raw detail" }, true)).toEqual({ id: "1", error: "raw detail" });
  });

  it("strips provider data and raw errors from job events for members only", () => {
    const event = { type: "job.succeeded", payload: { provider: "Cloudflare Workers AI", adapter: "workers-ai", path: "x/y.jpg" } };
    expect(memberMediaEvent(event, false)).toEqual({ type: "job.succeeded", payload: { path: "x/y.jpg" } });
    expect(memberMediaEvent(event, true)).toEqual(event);
    const failed = { type: "job.failed", payload: { progress: 0, error: "401 invalid key sk-secret" } };
    expect(memberMediaEvent(failed, false)).toEqual({ type: "job.failed", payload: { progress: 0, error: "MEDIA_FAILED" } });
  });
});
