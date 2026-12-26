import { createClient } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';
import { nativePreferencesStorage } from './native/preferencesStorage';
import { isSupabaseConfigured, supabaseKey, supabaseUrl } from './supabaseConfig';

export { isSupabaseConfigured };

const isNative = (() => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
})();

// Keep unconfigured local previews renderable; auth screens guard requests.
// In the app the session lives in native preferences, and the redirect URL is
// never parsed by the WebView (deep links are handled by appUrlOpen).
export const supabase = createClient(
  supabaseUrl || 'https://invalid.supabase.co',
  supabaseKey || 'missing-publishable-key',
  {
    auth: {
      persistSession: true,
      detectSessionInUrl: !isNative,
      ...(isNative ? { storage: nativePreferencesStorage } : {}),
    },
  },
);
