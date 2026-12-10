// A simple API wrapper for the Hono backend
import { supabase } from "./supabase";

const BASE_URL = '/api/v1';

/**
 * The Android app runs on https://localhost, so a relative /api path would hit
 * the WebView. In app builds the absolute API origin is prepended instead.
 */
export const API_ORIGIN =
  import.meta.env.VITE_PLATFORM === 'android'
    ? (import.meta.env.VITE_API_BASE_URL || 'https://ai.skteam.ir')
    : '';

/** Preserve explicit API paths; prefix only short version-relative paths. */
export function resolveApiPath(endpoint: string): string {
  if (endpoint === '/api' || endpoint.startsWith('/api/')) return `${API_ORIGIN}${endpoint}`;
  return `${API_ORIGIN}${BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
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
