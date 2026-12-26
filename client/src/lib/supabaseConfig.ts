export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
export const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "";

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

/**
 * A cheap local hint for public pages: only load the Supabase client when the browser
 * already holds a saved session. Guests on /, /login and /signup then need no Supabase JS.
 */
export function hasStoredSupabaseSession(): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    return Object.keys(localStorage).some(key => key.startsWith("sb-") && key.includes("-auth-token"));
  } catch {
    // Storage can be blocked in strict privacy modes. In that case keep the normal session check.
    return true;
  }
}
