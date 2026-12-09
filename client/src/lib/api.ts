// A simple API wrapper for the Hono backend
import { supabase } from "./supabase";

const BASE_URL = '/api/v1';

/** Preserve explicit API paths; prefix only short version-relative paths. */
export function resolveApiPath(endpoint: string): string {
  if (endpoint === '/api' || endpoint.startsWith('/api/')) return endpoint;
  return `${BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
}

/**
 * Authenticated fetch wrapper used across the client.
 * Attaches the Supabase session token + JSON content type,
 * and returns the raw Response (callers inspect .ok / .json()).
 */
export async function authenticatedFetch(
  endpoint: string,
  options?: RequestInit
): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? null;

  const headers = new Headers(options?.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  return fetch(resolveApiPath(endpoint), { ...options, headers });
}

export const api = {
  get: async (endpoint: string, options?: RequestInit) => {
    const response = await fetch(resolveApiPath(endpoint), {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options?.headers },
    });
    if (!response.ok) throw new Error(`API error: ${response.statusText}`);
    return response.json();
  },

  post: async (endpoint: string, data?: any, options?: RequestInit) => {
    const response = await fetch(resolveApiPath(endpoint), {
      method: 'POST',
      ...options,
      headers: { 'Content-Type': 'application/json', ...options?.headers },
      body: data ? JSON.stringify(data) : undefined,
    });
    if (!response.ok) throw new Error(`API error: ${response.statusText}`);
    return response.json();
  }
};
