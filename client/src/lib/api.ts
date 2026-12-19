// A simple API wrapper for the Hono backend
import { supabase } from "./supabase";
import { getGuestId, GUEST_HEADER } from "./guest";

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
  // Every request carries the guest device id; the server ignores it when a token is present.
  headers.set(GUEST_HEADER, getGuestId());
  // The panel session id lets the server close one device from the settings page.
  const sessionId = typeof localStorage === 'undefined' ? null : localStorage.getItem('sk.session.id');
  if (sessionId) headers.set('x-sk-session', sessionId);

  return fetch(resolveApiPath(endpoint), { ...options, headers });
}

/**
 * Small JSON helper on top of `authenticatedFetch`, so every call carries the session token.
 * A 401 signs the member out and sends them back to the sign-in screen with a clear message
 * instead of leaving an empty page.
 */
async function jsonRequest(endpoint: string, options: RequestInit & { data?: unknown } = {}): Promise<any> {
  const { data, ...rest } = options;
  const response = await authenticatedFetch(endpoint, {
    ...rest,
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  if (response.status === 401) {
    // A guest has no session: an auth-required section must not reload the page in a loop.
    const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
    if (data.session) {
      try { await supabase.auth.signOut(); } catch { /* already signed out */ }
      if (typeof window !== 'undefined') window.location.assign('/?signed-out=1');
    }
    throw new Error('UNAUTHORIZED');
  }
  if (!response.ok) {
    let code: string | undefined;
    try { code = ((await response.json()) as { error?: string }).error; } catch { /* not json */ }
    throw new Error(code ?? `HTTP_${response.status}`);
  }
  if (response.status === 204) return null;
  return response.json();
}

export const api = {
  get: (endpoint: string, options?: RequestInit) => jsonRequest(endpoint, { ...options, method: 'GET' }),
  post: (endpoint: string, data?: unknown, options?: RequestInit) => jsonRequest(endpoint, { ...options, method: 'POST', data }),
};
