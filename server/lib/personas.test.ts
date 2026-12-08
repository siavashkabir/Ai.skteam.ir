import { describe, expect, it } from "vitest";
import { parsePersona } from "./personas";

describe("persona validation", () => {
  it("accepts a normal persona and trims it", () => {
    const result = parsePersona({ name: "  Tutor ", systemPrompt: " Explain simply. ", description: "Math helper", language: "FA" }, { isAdmin: false });
    expect(result).toEqual({ ok: true, value: { name: "Tutor", systemPrompt: "Explain simply.", description: "Math helper", language: "fa" } });
  });
  it("requires a name and a prompt on create, but not on partial update", () => {
    expect(parsePersona({ systemPrompt: "x" }, { isAdmin: false })).toEqual({ ok: false, code: "INVALID_PERSONA_NAME" });
    expect(parsePersona({ name: "n" }, { isAdmin: false })).toEqual({ ok: false, code: "INVALID_PERSONA_PROMPT" });
    expect(parsePersona({ description: "only this" }, { isAdmin: false, partial: true })).toEqual({ ok: true, value: { description: "only this" } });
  });
  it("enforces length limits", () => {
    expect(parsePersona({ name: "n".repeat(81), systemPrompt: "x" }, { isAdmin: false })).toEqual({ ok: false, code: "INVALID_PERSONA_NAME" });
    expect(parsePersona({ name: "n", systemPrompt: "x".repeat(8001) }, { isAdmin: false })).toEqual({ ok: false, code: "INVALID_PERSONA_PROMPT" });
    expect(parsePersona({ name: "n", systemPrompt: "x", description: "d".repeat(301) }, { isAdmin: false })).toEqual({ ok: false, code: "INVALID_PERSONA_DESCRIPTION" });
    expect(parsePersona({ name: "n", systemPrompt: "x", language: "not a language" }, { isAdmin: false })).toEqual({ ok: false, code: "INVALID_PERSONA_LANGUAGE" });
  });
  it("lets only admins publish a persona", () => {
    expect(parsePersona({ name: "n", systemPrompt: "x", visibility: "public" }, { isAdmin: false })).toEqual({ ok: false, code: "PUBLIC_PERSONA_ADMIN_ONLY" });
    expect(parsePersona({ name: "n", systemPrompt: "x", visibility: "public" }, { isAdmin: true })).toEqual({ ok: true, value: { name: "n", systemPrompt: "x", visibility: "public" } });
    expect(parsePersona({ name: "n", systemPrompt: "x", visibility: "secret" }, { isAdmin: true })).toEqual({ ok: false, code: "INVALID_PERSONA_VISIBILITY" });
  });
});
