-- ROOZNEGAR 2.0 — PostgreSQL mapping (production reference)
-- The reference backend in server.mjs uses SQLite (node:sqlite) with the same logical schema.
-- Move to PostgreSQL by keeping this schema and replacing the data-access calls.
-- Secrets are never stored in user_states: the OpenRouter key lives only in server env.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,              -- scrypt$N$r$p$salt$hash (or argon2id in a managed deployment)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,              -- SHA-256 of the random session token; raw token stays in the HttpOnly cookie
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS user_states (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  envelope JSONB NOT NULL,                  -- {schemaVersion, meta, data, uiState}; uiState is ignored by sync clients
  revision BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT NOT NULL DEFAULT ''
);

-- Previous revisions kept on the server (last 10) so a push can never destroy data silently.
CREATE TABLE IF NOT EXISTS state_history (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision BIGINT NOT NULL,
  envelope JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, revision)
);

-- Optional normalized tables if reporting needs SQL over entities (phase 4+):
-- tasks, events, goals, habits, inbox, change_log with (user_id, updated_at) index for incremental sync.
-- For now the envelope JSONB keeps the offline-first client lossless.

CREATE TABLE IF NOT EXISTS ai_usage (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL,
  mode TEXT NOT NULL,
  ok BOOLEAN NOT NULL,
  upstream_status INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_user_time ON ai_usage(user_id, created_at);

CREATE TABLE IF NOT EXISTS error_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID,
  message TEXT NOT NULL,
  source TEXT,
  line INTEGER,
  col INTEGER,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_failures (
  id BIGSERIAL PRIMARY KEY,
  ip TEXT NOT NULL,
  username TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_auth_failures_time ON auth_failures(ip, created_at);
