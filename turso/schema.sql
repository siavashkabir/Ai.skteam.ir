-- Turso (libSQL) schema for usage logs and the cache. The Worker creates these tables itself on first use;
-- run this file only if you prefer to create them by hand (turso db shell <name> < turso/schema.sql).

CREATE TABLE IF NOT EXISTS usage_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  conversation_id TEXT,
  message_id TEXT,
  category TEXT NOT NULL,
  provider_id TEXT,
  provider_name TEXT,
  key_id TEXT,
  model TEXT,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  credits INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER,
  attempts INTEGER,
  status TEXT NOT NULL,
  error_code TEXT
   );

CREATE INDEX IF NOT EXISTS usage_logs_ts ON usage_logs(ts);

CREATE INDEX IF NOT EXISTS usage_logs_user_ts ON usage_logs(user_id, ts);

CREATE TABLE IF NOT EXISTS kv_cache (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL
   );
