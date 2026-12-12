import { describe, expect, it } from "vitest";
import { clearProviderDraft, PROVIDER_DRAFT_KEY, readProviderDraft, saveProviderDraft } from "./providerDraft";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
    raw: data,
  };
}

describe("provider draft", () => {
  it("keeps the endpoint and the chosen provider after leaving the page", () => {
    const storage = memoryStorage();
    saveProviderDraft(storage, { apiKey: "sk-secret", endpoint: "https://api.groq.com/openai/v1", providerName: "Groq", displayName: "Groq" });
    const draft = readProviderDraft<Record<string, unknown>>(storage);
    expect(draft?.endpoint).toBe("https://api.groq.com/openai/v1");
    expect(draft?.providerName).toBe("Groq");
  });

  it("never writes the API key to browser storage", () => {
    const storage = memoryStorage();
    saveProviderDraft(storage, { apiKey: "sk-secret-value", endpoint: "https://example.com" });
    const stored = storage.raw.get(PROVIDER_DRAFT_KEY) ?? "";
    expect(stored).not.toContain("sk-secret-value");
    expect(JSON.parse(stored).apiKey).toBe("");
  });

  it("clears the draft after saving", () => {
    const storage = memoryStorage();
    saveProviderDraft(storage, { endpoint: "https://example.com" });
    clearProviderDraft(storage);
    expect(readProviderDraft(storage)).toBeNull();
  });
});
