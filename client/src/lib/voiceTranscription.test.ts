import { describe, expect, it } from "vitest";
import { canTranscribe } from "./voiceTranscription";
import { selectTranscriptionModel } from "../../../server/lib/voiceModels";

const base = {
  enabled: true, availability: "available", providerEnabled: true,
  providerId: "p1", endpoint: "https://api.example.com/v1", sortOrder: 10,
};

describe("voice transcription", () => {
  it("accepts speech-to-text names only", () => {
    expect(canTranscribe("openai/whisper-1")).toBe(true);
    expect(canTranscribe("whisper-large-v3")).toBe(true);
    // A chat model that happens to accept audio is not a transcription endpoint.
    expect(canTranscribe("gpt-4o-audio-preview")).toBe(false);
    expect(canTranscribe("tts-1")).toBe(false);
    expect(canTranscribe(null)).toBe(false);
  });

  it("picks the first enabled transcription model and skips others", () => {
    const picked = selectTranscriptionModel([
      { ...base, modelId: "m1", catalogKey: "tts-1", sortOrder: 1 },
      { ...base, modelId: "m2", catalogKey: "whisper-1", sortOrder: 5 },
      { ...base, modelId: "m3", catalogKey: "whisper-large", sortOrder: 2 },
    ]);
    expect(picked?.modelId).toBe("m3");
  });

  it("returns nothing when no transcription model is usable", () => {
    expect(selectTranscriptionModel([{ ...base, modelId: "m", catalogKey: "tts-1" }])).toBeNull();
    expect(selectTranscriptionModel([{ ...base, modelId: "m", catalogKey: "whisper-1", enabled: false }])).toBeNull();
    expect(selectTranscriptionModel([])).toBeNull();
  });
});
