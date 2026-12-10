/**
 * Supabase auth storage for the Capacitor app. localStorage is cleared by the
 * Android WebView in some cases, so the session goes to native preferences.
 * Every method imports the plugin lazily, so the web bundle stays small.
 */
export const nativePreferencesStorage = {
  async getItem(key: string): Promise<string | null> {
    const { Preferences } = await import("@capacitor/preferences");
    const { value } = await Preferences.get({ key });
    return value ?? null;
  },
  async setItem(key: string, value: string): Promise<void> {
    const { Preferences } = await import("@capacitor/preferences");
    await Preferences.set({ key, value });
  },
  async removeItem(key: string): Promise<void> {
    const { Preferences } = await import("@capacitor/preferences");
    await Preferences.remove({ key });
  },
};
