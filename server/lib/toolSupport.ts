/** True only when the catalog/owner explicitly says this model accepts tool calls. */
export function modelSupportsTools(capabilities: unknown): boolean {
  if (!capabilities || typeof capabilities !== "object") return false;
  const row = capabilities as Record<string, unknown>;
  for (const key of ["tools", "tool_calling", "function_calling", "tool_use", "supports_tools", "supportsTools"]) {
    if (key in row) {
      const value = row[key];
      if (value === true || value === "true" || value === "supported") return true;
      if (value === false || value === "false" || value === "unsupported") return false;
    }
  }
  for (const key of ["capabilities", "features", "tasks"]) {
    const value = row[key];
    if (Array.isArray(value) && value.some(item => ["tools", "tool_calling", "function_calling", "tool_use"].includes(String(item).toLowerCase()))) return true;
  }
  return false;
}

/** Adds/removes the explicit `tools` flag while keeping every other capability untouched. */
export function withToolSupport(capabilities: unknown, supported: boolean): Record<string, unknown> {
  const base = capabilities && typeof capabilities === "object" && !Array.isArray(capabilities) ? { ...(capabilities as Record<string, unknown>) } : {};
  base.tools = supported;
  return base;
}
