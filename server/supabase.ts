import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { env } from "./env";

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;

export function isSupabaseServerConfigured(): boolean {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY);
}

export function createUserClient(accessToken: string): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) throw new Error("Supabase runtime is not configured");
  return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { ...clientOptions, global: { headers: { Authorization: `Bearer ${accessToken}` } } });
}

export function createServiceRoleClient(): SupabaseClient | null {
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!env.SUPABASE_URL || !serviceRoleKey) return null;
  return createClient(env.SUPABASE_URL, serviceRoleKey, clientOptions);
}

export async function authenticateSupabaseRequest(authorization?: string | null): Promise<{ client: SupabaseClient; user: User } | null> {
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token || !isSupabaseServerConfigured()) return null;
  const client = createUserClient(token);
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return null;
  return { client, user: data.user };
}
