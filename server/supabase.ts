import { createClient, type SupportedStorage } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(url && publishableKey);

const memory = new Map<string, string>();
const sessionStorage: SupportedStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => { memory.set(key, value); },
  removeItem: (key) => { memory.delete(key); },
};

const browserStorage: SupportedStorage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
  removeItem: (key) => window.localStorage.removeItem(key),
};

function authStorage(): SupportedStorage {
  const selected = () => {
    try {
      return window.localStorage.getItem("sk_remember_login") === "false" ? sessionStorage : browserStorage;
    } catch {
      return sessionStorage;
    }
  };
  return {
    getItem: (key) => selected().getItem(key),
    setItem: (key, value) => selected().setItem(key, value),
    removeItem: (key) => { browserStorage.removeItem(key); sessionStorage.removeItem(key); },
  };
}

export const supabase = isSupabaseConfigured
  ? createClient(url!, publishableKey!, {
      auth: {
        storage: authStorage(),
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
