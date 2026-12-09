import { createClient } from "@supabase/supabase-js";
import { env } from "./env";

function requiredConfig(name: "SUPABASE_URL" | "SUPABASE_PUBLISHABLE_KEY" | "SUPABASE_SERVICE_ROLE_KEY"): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Missing required Worker setting: ${name}`);
  return value;
}

/** Server-only client for trusted database operations. Never return this client to the browser. */
export function createServiceRoleClient() {
  return createClient(requiredConfig("SUPABASE_URL"), requiredConfig("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/** Validate a bearer token with Supabase Auth and return an RLS-scoped client for that user. */
export async function authenticateSupabaseRequest(authorization?: string | null) {
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  const token = match[1].trim();
  if (!token) return null;

  const url = requiredConfig("SUPABASE_URL");
  const publishableKey = requiredConfig("SUPABASE_PUBLISHABLE_KEY");
  const client = createClient(url, publishableKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return null;
  return { user: data.user, client };
}
