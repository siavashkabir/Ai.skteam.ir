import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

const generateMock = vi.hoisted(() => vi.fn());
vi.mock("./mediaProviders", async importOriginal => {
  const actual = await importOriginal<typeof import("./mediaProviders")>();
  return {
    ...actual,
    generateMedia: (...args: Parameters<typeof actual.generateMedia>) => generateMock(...args),
  };
});

import { adapterFor, generateMedia, mediaChain, mediaErrorFa, type MediaConnection, type MediaReferenceImage } from "./mediaProviders";
import { isImageEditRequest } from "../lib/imageEditIntent";
import { bytesToBase64, loadReferenceImages, sanitizeReferenceIds } from "./imageEdit";
import { runMediaJob } from "./mediaRunner";

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const REF_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const REF_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const refs: MediaReferenceImage[] = [
  { id: REF_A, name: "person.png", mimeType: "image/png", base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" },
  { id: REF_B, name: "shirt.jpg", mimeType: "image/jpeg", base64: "/9j/4AAQSkZJRgABAQAAAQABAAD" },
];

const openAi: MediaConnection = {
  id: "p-openai", provider_name: "OpenAI", display_name: "OpenAI",
  endpoint: "https://api.openai.com/v1", default_model: "gpt-image-1", enabled: true, metadata: null,
};
const gemini: MediaConnection = {
  id: "p-gemini", provider_name: "Google Gemini", display_name: "Gemini",
  endpoint: "https://generativelanguage.googleapis.com/v1beta", default_model: "gemini-2.5-flash-image", enabled: true, metadata: null,
};
const workersAi: MediaConnection = {
  id: "p-cf", provider_name: "Cloudflare Workers AI", display_name: "Workers AI",
  endpoint: "https://api.cloudflare.com/client/v4/accounts/abc/ai/v1", default_model: "@cf/black-forest-labs/flux-1-schnell", enabled: true, metadata: null,
};
const everypixel: MediaConnection = {
  id: "p-ep", provider_name: "Everypixel", display_name: "Everypixel",
  endpoint: "https://api.everypixel.com/v1", default_model: null, enabled: true, metadata: { media: true, media_kinds: ["image"] },
};
const fluxEditModel = "@cf/black-forest-labs/flux-2-klein-4b";

describe("image edit intent on the server", () => {
  it("detects an edit only when reference photos are present", () => {
    expect(isImageEditRequest("لباس عکس دوم را تن آدم عکس اول کن", 2)).toBe(true);
    expect(isImageEditRequest("لباس عکس دوم را تن آدم عکس اول کن", 0)).toBe(false);
    expect(isImageEditRequest("یک عکس تازه بساز", 2)).toBe(false);
  });
});

describe("image-to-image provider request", () => {
  it("sends both uploaded photos to OpenAI /images/edits as multipart files", () => {
    const request = adapterFor(openAi).build({
      endpoint: openAi.endpoint!, model: "gpt-image-1", apiKey: "k", prompt: "put the shirt on the person",
      kind: "image", spec: {}, edit: true, referenceImages: refs,
    });
    expect(request).toBeTruthy();
    expect(request?.url).toBe("https://api.openai.com/v1/images/edits");
    // FormData sets its own boundary, so no manual Content-Type header.
    expect(request?.headers["Content-Type"]).toBeUndefined();
    expect(request?.form).toBeInstanceOf(FormData);
    const form = request!.form!;
    expect(form.get("model")).toBe("gpt-image-1");
    expect(form.get("prompt")).toBe("put the shirt on the person");
    const images = form.getAll("image[]");
    expect(images).toHaveLength(2);
    expect((images[0] as File).name).toBe("person.png");
    expect((images[1] as File).name).toBe("shirt.jpg");
  });

  it("sends both uploaded photos as inline image parts to Gemini", () => {
    const request = adapterFor(gemini).build({
      endpoint: gemini.endpoint!, model: "gemini-2.5-flash-image", apiKey: "k", prompt: "put the shirt on the person",
      kind: "image", spec: {}, edit: true, referenceImages: refs,
    });
    const body = JSON.parse(request!.body!) as { contents: Array<{ parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> }> };
    const parts = body.contents[0].parts;
    expect(parts[0].text).toBe("put the shirt on the person");
    expect(parts.filter(part => part.inlineData)).toEqual([
      { inlineData: { mimeType: "image/png", data: refs[0].base64 } },
      { inlineData: { mimeType: "image/jpeg", data: refs[1].base64 } },
    ]);
  });

  it("sends both uploaded photos to Cloudflare FLUX.2 as multipart input_image_0 and input_image_1", () => {
    const request = adapterFor(workersAi).build({
      endpoint: workersAi.endpoint!, model: fluxEditModel, apiKey: "k", prompt: "put the shirt on the person",
      kind: "image", spec: {}, edit: true, referenceImages: refs,
    });
    expect(request).toBeTruthy();
    expect(request?.url).toBe(`https://api.cloudflare.com/client/v4/accounts/abc/ai/run/${fluxEditModel}`);
    expect(request?.form).toBeInstanceOf(FormData);
    const form = request!.form!;
    expect(form.get("prompt")).toBe("put the shirt on the person");
    expect(form.getAll("input_image_0")).toHaveLength(1);
    expect(form.getAll("input_image_1")).toHaveLength(1);
    expect((form.get("input_image_0") as File).name).toBe("person.png");
    expect((form.get("input_image_1") as File).name).toBe("shirt.jpg");
  });

  it("sends a Stable Diffusion img2img model the first photo as base64", () => {
    const request = adapterFor(workersAi).build({
      endpoint: workersAi.endpoint!, model: "@cf/stabilityai/stable-diffusion-xl-base-1.0", apiKey: "k", prompt: "put the shirt on the person",
      kind: "image", spec: {}, edit: true, referenceImages: refs,
    });
    expect(request?.url).toContain("/ai/run/@cf/stabilityai/stable-diffusion-xl-base-1.0");
    const body = JSON.parse(request!.body!) as { prompt: string; image_b64: string; strength: number };
    expect(body.image_b64).toBe(refs[0].base64);
    expect(body.strength).toBeGreaterThan(0);
  });

  it("never uses The text-to-image flux-1 model for an edit", () => {
    const request = adapterFor(workersAi).build({
      endpoint: workersAi.endpoint!, model: "@cf/black-forest-labs/flux-1-schnell", apiKey: "k", prompt: "edit",
      kind: "image", spec: {}, edit: true, referenceImages: refs,
    });
    expect(request).toBeNull();
  });

  it("keeps analysis-only providers out of the edit chain but allows Workers AI editing", () => {
    expect(mediaChain([workersAi, openAi, gemini, everypixel], "image", { edit: true }).map(item => item.id)).toEqual(["p-cf", "p-openai", "p-gemini"]);
    // Plain generation still allows Workers AI.
    expect(mediaChain([workersAi, openAi, gemini], "image").map(item => item.id)).toEqual(["p-cf", "p-openai", "p-gemini"]);
  });

  it("returns an explicit not-configured answer when no edit-capable provider is connected", async () => {
    const svc = { rpc: vi.fn() } as unknown as SupabaseClient;
    const actual = await vi.importActual<typeof import("./mediaProviders")>("./mediaProviders");
    const result = await actual.generateMedia(svc, {
      kind: "image", prompt: "put the shirt on the person", spec: {}, connections: [everypixel], edit: true, referenceImages: refs,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.attempts[0].error).toBe("IMAGE_EDIT_NOT_CONFIGURED");
      expect(mediaErrorFa(result.attempts)).toContain("مدل یا ارائه‌دهندهٔ ویرایش تصویر تنظیم نشده است");
    }
    // A Cloudflare connection with only a text-to-image default model is skipped, not called.
    const skipped = await actual.generateMedia(svc, {
      kind: "image", prompt: "put the shirt on the person", spec: {}, connections: [workersAi], edit: true, referenceImages: refs,
    });
    expect(skipped.ok).toBe(false);
    if (!skipped.ok) expect(skipped.attempts[0].error).toBe("IMAGE_EDIT_NOT_CONFIGURED");
    expect(svc.rpc).not.toHaveBeenCalled();
  });

  it("explains a 429 quota error and a 410 retired model in Persian", () => {
    expect(mediaErrorFa([{ provider: "Google Gemini", status: 429, error: "HTTP_429" }])).toContain("سهمیه یا اعتبار");
    expect(mediaErrorFa([{ provider: "Cloudflare Workers AI", status: 410, error: "HTTP_410" }])).toContain("بازنشسته شده");
  });

  it("marks FLUX.2 and Stable Diffusion as editors but not flux-1-schnell", async () => {
    const { isImageEditModel, pickMediaModels, hasReadyMediaModel } = await import("./mediaModels");
    const rows = [
      { provider_connection_id: "p-cf", catalog_key: "@cf/black-forest-labs/flux-1-schnell", category: "image", enabled: true, availability_status: "available" },
      { provider_connection_id: "p-cf", catalog_key: fluxEditModel, category: "image", enabled: true, availability_status: "available" },
      { provider_connection_id: "p-cf", catalog_key: "@cf/stabilityai/stable-diffusion-xl-base-1.0", category: "image", enabled: true, availability_status: "available" },
    ];
    expect(isImageEditModel(rows[0])).toBe(false);
    expect(isImageEditModel(rows[1])).toBe(true);
    expect(isImageEditModel(rows[2])).toBe(true);
    expect(pickMediaModels("image", rows)).toEqual({ "p-cf": "@cf/black-forest-labs/flux-1-schnell" });
    expect(pickMediaModels("image", rows, { edit: true })).toEqual({ "p-cf": fluxEditModel });
    expect(hasReadyMediaModel("image", [rows[0]], { edit: true })).toBe(false);
    expect(hasReadyMediaModel("image", rows, { edit: true })).toBe(true);
  });

  it("reports image edit readiness from the real edit model, not from flux-1", async () => {
    const { imageEditReadiness } = await import("./imageEdit");
    const fake = (data: Record<string, unknown[]>) => ({
      from: (table: string) => {
        const list = data[table] ?? [];
        const q = { select: () => q, eq: () => q, in: () => q, limit: async () => ({ data: list, error: null }) };
        return q;
      },
    }) as never;
    const connections = [{ id: "p-cf", provider_name: "Cloudflare Workers AI", display_name: "Workers AI", endpoint: workersAi.endpoint, default_model: "@cf/openai/gpt-oss-120b", enabled: true, member_visible: true, metadata: {} }];
    const result = await imageEditReadiness(fake({
      provider_connections: connections,
      ai_models: [{ provider_connection_id: "p-cf", catalog_key: fluxEditModel, category: "image", enabled: true, availability_status: "available" }],
      ai_provider_keys: [{ provider_connection_id: "p-cf", status: "active" }],
    }), { allowAllProviders: true });
    expect(result.ready).toBe(true);
    expect(result.model).toBe(fluxEditModel);

    const noEditor = await imageEditReadiness(fake({
      provider_connections: connections,
      ai_models: [{ provider_connection_id: "p-cf", catalog_key: "@cf/black-forest-labs/flux-1-schnell", category: "image", enabled: true, availability_status: "available" }],
      ai_provider_keys: [{ provider_connection_id: "p-cf", status: "active" }],
    }), { allowAllProviders: true });
    expect(noEditor.ready).toBe(false);
    expect(noEditor.reason).toBe("NO_IMAGE_EDIT_MODEL");
  });
});

describe("reference photo loading", () => {
  it("keeps only valid file ids and in order", () => {
    expect(sanitizeReferenceIds([REF_A, "bad", REF_B, REF_A])).toEqual([REF_A, REF_B]);
    expect(sanitizeReferenceIds("not-array")).toEqual([]);
    expect(bytesToBase64(new Uint8Array([104, 105]))).toBe("aGk=");
  });

  it("loads both owned photos from private storage as base64", async () => {
    const stored: Record<string, Uint8Array> = {
      [`${OWNER_ID}/a.png`]: new TextEncoder().encode("person-bytes"),
      [`${OWNER_ID}/b.jpg`]: new TextEncoder().encode("shirt-bytes"),
    };
    const svc = {
      from: () => ({
        select: () => ({
          in: () => ({
            eq: async () => ({
              data: [
                { id: REF_A, original_name: "person.png", mime_type: "image/png", size_bytes: 12, object_key: `${OWNER_ID}/a.png` },
                { id: REF_B, original_name: "shirt.jpg", mime_type: "image/jpeg", size_bytes: 11, object_key: `${OWNER_ID}/b.jpg` },
              ],
              error: null,
            }),
          }),
        }),
      }),
      storage: { from: () => ({ download: async (key: string) => ({ data: new Blob([stored[key]]), error: null }) }) },
    } as unknown as SupabaseClient;
    const result = await loadReferenceImages(svc, OWNER_ID, [REF_A, REF_B]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.images).toHaveLength(2);
      expect(result.images[0].name).toBe("person.png");
      expect(new TextDecoder().decode(result.images[0].bytes)).toBe("person-bytes");
      expect(result.images[1].mimeType).toBe("image/jpeg");
      expect(result.images[1].base64).toBe(bytesToBase64(stored[`${OWNER_ID}/b.jpg`]));
    }
  });
});

type Row = Record<string, unknown>;

function fakeRunnerClient() {
  const tables: Record<string, Row[]> = {
    provider_connections: [{ id: "p-openai", provider_name: "OpenAI", display_name: "OpenAI", endpoint: "https://api.openai.com/v1", default_model: "gpt-image-1", enabled: true, member_visible: true, metadata: null }],
    ai_models: [{ provider_connection_id: "p-openai", catalog_key: "gpt-image-1", category: "image", enabled: true, availability_status: "ready" }],
    files: [
      { id: REF_A, owner_id: OWNER_ID, original_name: "person.png", mime_type: "image/png", size_bytes: 5, object_key: `${OWNER_ID}/person.png` },
      { id: REF_B, owner_id: OWNER_ID, original_name: "shirt.jpg", mime_type: "image/jpeg", size_bytes: 5, object_key: `${OWNER_ID}/shirt.jpg` },
    ],
    media_jobs: [],
    media_job_outputs: [],
    audit_logs: [],
  };
  const blobs: Record<string, Uint8Array> = {
    [`${OWNER_ID}/person.png`]: new TextEncoder().encode("person"),
    [`${OWNER_ID}/shirt.jpg`]: new TextEncoder().encode("shirt"),
  };
  const from = (table: string) => {
    const rows = () => (tables[table] ??= []);
    const state: { op: string; payload?: Row | Row[]; filters: Array<(row: Row) => boolean>; mode: "many" | "single" | "maybe" } = { op: "select", filters: [], mode: "many" };
    const execute = () => {
      if (state.op === "insert") {
        const list = Array.isArray(state.payload) ? state.payload : [state.payload ?? {}];
        const created = list.map(row => {
          const next = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row };
          rows().push(next);
          return { ...next };
        });
        return state.mode === "many" ? created : created[0] ?? null;
      }
      if (state.op === "update") {
        const changed = rows().filter(row => state.filters.every(filter => filter(row)));
        for (const row of changed) Object.assign(row, state.payload ?? {});
        return changed;
      }
      return rows().filter(row => state.filters.every(filter => filter(row)));
    };
    const query = {
      select() { return query; },
      insert(payload: Row | Row[]) { state.op = "insert"; state.payload = payload; return query; },
      update(payload: Row) { state.op = "update"; state.payload = payload; return query; },
      eq(column: string, value: unknown) { state.filters.push(row => row[column] === value); return query; },
      in(column: string, values: unknown[]) { state.filters.push(row => values.includes(row[column])); return query; },
      order() { return query; },
      limit() { return query; },
      maybeSingle() { state.mode = "maybe"; return query; },
      single() { state.mode = "single"; return query; },
      then(resolve: (value: { data: unknown; error: null }) => unknown) {
        const data = execute();
        const result = state.mode === "many" ? data : Array.isArray(data) ? data[0] ?? null : data;
        return Promise.resolve({ data: result, error: null }).then(resolve);
      },
    };
    return query;
  };
  const rpc = async (name: string) => {
    if (name === "claim_provider_key") return { data: [{ r_id: "k1", r_ciphertext: "cipher", r_key_version: 1, r_label: "k1" }], error: null };
    return { data: null, error: null };
  };
  const storage = {
    from: () => ({
      download: async (key: string) => ({ data: new Blob([blobs[key] ?? new Uint8Array()]), error: null }),
      upload: async () => ({ data: { path: "uploaded" }, error: null }),
    }),
  };
  return { svc: { from, rpc, storage } as unknown as SupabaseClient, tables };
}

describe("image edit runner", () => {
  it("passes both reference photos to the image-edit provider and saves the output in member files", async () => {
    const { svc, tables } = fakeRunnerClient();
    tables.media_jobs.push({ id: "job-1", owner_id: OWNER_ID, kind: "image.edit", status: "reserved" });
    generateMock.mockReset().mockResolvedValue({
      ok: true, provider: "OpenAI", adapter: "openai-images",
      output: { kind: "image", bytes: new Uint8Array([137, 80, 78, 71]), mimeType: "image/png", extension: "png" },
    });
    const outcome = await runMediaJob(svc, {
      id: "job-1", owner_id: OWNER_ID, kind: "image.edit", status: "reserved", prompt: "put the shirt on the person",
      params: { referenceFileIds: [REF_A, REF_B], mode: "edit" }, reservation_id: null,
    });
    expect(outcome.status).toBe("succeeded");
    const input = generateMock.mock.calls[0][1] as { edit: boolean; referenceImages: Array<{ name: string }> };
    expect(input.edit).toBe(true);
    expect(input.referenceImages.map(item => item.name)).toEqual(["person.png", "shirt.jpg"]);
    // Output file row is created automatically in the member's file list.
    const saved = tables.files.find(row => String(row.original_name ?? "").startsWith("skteam-image-edit-"));
    expect(saved).toBeTruthy();
    expect(saved?.owner_id).toBe(OWNER_ID);
    expect(saved?.object_key).toContain(`${OWNER_ID}/media/job-1.png`);
    expect(tables.media_job_outputs).toHaveLength(1);
    expect(tables.files).toHaveLength(3);
    // The job row itself carries the real output path and timestamps for the first response.
    const job = tables.media_jobs.find(row => row.id === "job-1");
    expect(job?.status).toBe("succeeded");
    expect(job?.output_paths).toEqual([`${OWNER_ID}/media/job-1.png`]);
    expect(job?.started_at).toBeTruthy();
    expect(job?.completed_at).toBeTruthy();
  });

  it("records an owner-visible audit row when no image-edit provider is configured", async () => {
    const { svc, tables } = fakeRunnerClient();
    generateMock.mockReset().mockResolvedValue({
      ok: false,
      attempts: [{ provider: "image-edit", status: 0, error: "IMAGE_EDIT_NOT_CONFIGURED" }],
    });
    const outcome = await runMediaJob(svc, {
      id: "job-2", owner_id: OWNER_ID, kind: "image.edit", status: "reserved", prompt: "edit the photo",
      params: { referenceFileIds: [REF_A, REF_B], mode: "edit" }, reservation_id: null,
    });
    expect(outcome.status).toBe("failed");
    if (outcome.status === "failed") expect(outcome.detail).toContain("ارائه‌دهندهٔ ویرایش تصویر");
    const audit = tables.audit_logs.find(row => row.action === "media.image_edit.unavailable");
    expect(audit).toBeTruthy();
    expect(audit?.actor_id).toBe(OWNER_ID);
    expect((audit?.metadata as { referenceCount?: number }).referenceCount).toBe(2);
  });
});
