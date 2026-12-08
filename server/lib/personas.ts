export type PersonaInput = { name: string; description: string | null; systemPrompt: string; language: string | null; visibility: "private" | "public" };
export const MAX_PERSONAS_PER_MEMBER = 30;

/** Validates a persona from a request body. Only admins may publish (`public`). */
export function parsePersona(body: any, options: { isAdmin: boolean; partial?: boolean }): { ok: true; value: Partial<PersonaInput> } | { ok: false; code: string } {
  const value: Partial<PersonaInput> = {};
  const has = (key: string) => body?.[key] !== undefined;
  if (has("name") || !options.partial) {
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 80) return { ok: false, code: "INVALID_PERSONA_NAME" };
    value.name = name;
  }
  if (has("description")) {
    const description = body.description === null ? "" : typeof body.description === "string" ? body.description.trim() : null;
    if (description === null || description.length > 300) return { ok: false, code: "INVALID_PERSONA_DESCRIPTION" };
    value.description = description || null;
  }
  if (has("systemPrompt") || !options.partial) {
    const prompt = typeof body?.systemPrompt === "string" ? body.systemPrompt.trim() : "";
    if (!prompt || prompt.length > 8000) return { ok: false, code: "INVALID_PERSONA_PROMPT" };
    value.systemPrompt = prompt;
  }
  if (has("language")) {
    const language = typeof body.language === "string" ? body.language.trim().toLowerCase() : "";
    if (language && !/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(language)) return { ok: false, code: "INVALID_PERSONA_LANGUAGE" };
    value.language = language || null;
  }
  if (has("visibility")) {
    if (body.visibility !== "private" && body.visibility !== "public") return { ok: false, code: "INVALID_PERSONA_VISIBILITY" };
    if (body.visibility === "public" && !options.isAdmin) return { ok: false, code: "PUBLIC_PERSONA_ADMIN_ONLY" };
    value.visibility = body.visibility;
  }
  return { ok: true, value };
}
