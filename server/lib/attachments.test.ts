import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { attachmentBundle, attachmentContext } from "./attachments";

const OWNER = "11111111-1111-4111-8111-111111111111";
const IMG = "22222222-2222-4222-8222-222222222222";
const TXT = "33333333-3333-4333-8333-333333333333";

function fakeSvc(rows: Array<Record<string, unknown>>, blobs: Record<string, Uint8Array>) {
  const query = {
    select: () => query,
    in: () => query,
    eq: async () => ({ data: rows, error: null }),
  };
  const svc = {
    from: () => query,
    storage: {
      from: () => ({
        download: async (key: string) => {
          const bytes = blobs[key];
          return bytes ? { data: new Blob([bytes]), error: null } : { data: null, error: { message: "missing" } };
        },
      }),
    },
  } as unknown as SupabaseClient;
  return svc;
}

describe("attachment bundle", () => {
  it("downloads a real image and returns it as base64 for the vision model", async () => {
    const imageBytes = new TextEncoder().encode("PNG-BYTES");
    const textBytes = new TextEncoder().encode("hello notes");
    const svc = fakeSvc([
      { id: IMG, original_name: "face.png", mime_type: "image/png", size_bytes: imageBytes.length, object_key: `${OWNER}/face.png` },
      { id: TXT, original_name: "notes.txt", mime_type: "text/plain", size_bytes: textBytes.length, object_key: `${OWNER}/notes.txt` },
    ], {
      [`${OWNER}/face.png`]: imageBytes,
      [`${OWNER}/notes.txt`]: textBytes,
    });
    const bundle = await attachmentBundle(svc, OWNER, [IMG, TXT]);
    expect(bundle.images).toHaveLength(1);
    expect(bundle.images[0]).toEqual({
      mimeType: "image/png",
      base64: Buffer.from("PNG-BYTES").toString("base64"),
      name: "face.png",
    });
    expect(bundle.context).toContain("face.png");
    expect(bundle.context).toContain("hello notes");
    expect(bundle.context).not.toContain("نمی‌توانی عکس را ببینی");
  });

  it("reports a missing image honestly instead of pretending it was sent", async () => {
    const svc = fakeSvc([
      { id: IMG, original_name: "face.png", mime_type: "image/png", size_bytes: 20, object_key: `${OWNER}/gone.png` },
    ], {});
    const bundle = await attachmentBundle(svc, OWNER, [IMG]);
    expect(bundle.images).toEqual([]);
    expect(bundle.context).toContain("خواندن فایل عکس انجام نشد");
  });

  it("keeps attachmentContext as the text view", async () => {
    const textBytes = new TextEncoder().encode("manual");
    const svc = fakeSvc([
      { id: TXT, original_name: "guide.md", mime_type: "text/markdown", size_bytes: textBytes.length, object_key: `${OWNER}/guide.md` },
    ], { [`${OWNER}/guide.md`]: textBytes });
    expect(await attachmentContext(svc, OWNER, [TXT])).toContain("manual");
  });
});
