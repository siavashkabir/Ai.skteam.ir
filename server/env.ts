/** Runtime configuration. On Cloudflare these come from `wrangler.toml` [vars] and dashboard secrets. */
export interface Env {
  ASSETS?: { fetch(request: Request): Promise<Response> };
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  /** Server-only. Never expose to the browser bundle. */
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SK_PROVIDER_ENCRYPTION_KEY?: string;
  SK_RUNNER_SECRET?: string;
  SK_REQUIRE_ADMIN_MFA?: string;
  SK_MAX_OUTPUT_TOKENS?: string;
  /** The panel owner. If the row still says member, the role is repaired on the next message. */
  OWNER_EMAIL?: string;
  /** Turso (libSQL) for usage logs and the model/config cache. Optional: without it logging and caching are skipped. */
  TURSO_DATABASE_URL?: string;
  TURSO_AUTH_TOKEN?: string;
  /** Optional master keys for rotation: SK_ENCRYPTION_KEY_V2, V3, ... (version 1 is SK_PROVIDER_ENCRYPTION_KEY). */
  SK_ENCRYPTION_KEY_V2?: string;
  SK_ENCRYPTION_KEY_V3?: string;
  SK_AI_PROVIDER?: string;
  SK_AI_MODEL?: string;
  SK_AI_BASE_URL?: string;
  SK_AI_API_KEY?: string;
  SK_PUBLIC_APP_URL?: string;
  SK_ZARINPAL_MERCHANT_ID?: string;
  SK_ZARINPAL_SANDBOX?: string;
  SK_MANUAL_PAYMENT_ENABLED?: string;
  SK_MEDIA_RUNNER_SECRET?: string;
  /** Optional GitHub OAuth app. Without both values the member connects with a token instead. */
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** Optional server token for public model search/inspect, so shared egress IPs do not hit the anonymous limit. */
  GITHUB_TOKEN?: string;
  /** Public origin used for OAuth redirects. */
  APP_ORIGIN?: string;
  /** Web Push: the public key is safe to ship; the private key is a Cloudflare secret. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  /** Workers AI binding. No key needed: the model runs inside the account. */
  AI?: { run: (model: string, input: unknown) => Promise<unknown> };
  /** Base URL of the Render backup service. Empty disables the watchdog cron. */
  RENDER_BACKUP_URL?: string;
  /** Optional trade-source keys. Without a key, the source reports "missing_key" and shows no number. */
  BRSAPI_KEY?: string;
  TINDEX_KEY?: string;
  TINDEX_API_URL?: string;
  WALLEX_KEY?: string;
  COINGECKO_API_KEY?: string;
  OKX_API_KEY?: string;
  /** Groq: chat provider fallback and speech-to-text with Whisper. Set as a Worker secret. */
  GROQ_API_KEY?: string;
  GROQ_API_URL?: string;
  GROQ_CHAT_MODEL?: string;
  GROQ_TRANSCRIBE_MODEL?: string;
  /** Exa: web search provider. Set as a Worker secret. */
  EXA_API_KEY?: string;
}

/** Filled once per isolate by the worker entry; values never change between requests. */
export const env: Env = {};

export function bindEnv(source: Env): void {
  Object.assign(env, source);
}

/** Hono generic: `c.env` is the Cloudflare bindings object. */
export type AppEnv = { Bindings: Env };
