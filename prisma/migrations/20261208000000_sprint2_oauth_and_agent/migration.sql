-- Sprint 2: Multi-Agent MCP OAuth 2.1 + CIMD + DCR Authorization Server Tables (Idempotent)

CREATE TABLE IF NOT EXISTS "McpOAuthClient" (
  "id"                         TEXT PRIMARY KEY,
  "client_id"                  TEXT NOT NULL UNIQUE,
  "client_name"                TEXT NOT NULL,
  "redirect_uris"              TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "token_endpoint_auth_method" TEXT NOT NULL DEFAULT 'none',
  "cimd_url"                   TEXT,
  "is_dynamic"                 BOOLEAN NOT NULL DEFAULT false,
  "created_at"                 TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "McpOAuthAuthorizationCode" (
  "id"                    TEXT PRIMARY KEY,
  "code_hash"             TEXT NOT NULL UNIQUE,
  "client_id"             TEXT NOT NULL,
  "user_id"               UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "redirect_uri"          TEXT NOT NULL,
  "code_challenge"        TEXT NOT NULL,
  "code_challenge_method" TEXT NOT NULL DEFAULT 'S256',
  "resource"              TEXT,
  "scopes"                TEXT[] NOT NULL DEFAULT ARRAY['*']::TEXT[],
  "expires_at"            TIMESTAMP(3) NOT NULL,
  "consumed_at"           TIMESTAMP(3),
  "created_at"            TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "McpOAuthAuthorizationCode_user_id_idx" ON "McpOAuthAuthorizationCode"("user_id");
CREATE INDEX IF NOT EXISTS "McpOAuthAuthorizationCode_expires_at_idx" ON "McpOAuthAuthorizationCode"("expires_at");

CREATE TABLE IF NOT EXISTS "McpOAuthGrant" (
  "id"                   TEXT PRIMARY KEY,
  "user_id"              UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "client_id"            TEXT NOT NULL,
  "client_name"          TEXT NOT NULL,
  "scopes"               TEXT[] NOT NULL DEFAULT ARRAY['*']::TEXT[],
  "resource"             TEXT,
  "access_token_prefix"  TEXT NOT NULL,
  "access_token_hash"    TEXT NOT NULL UNIQUE,
  "refresh_token_prefix" TEXT NOT NULL,
  "refresh_token_hash"   TEXT NOT NULL UNIQUE,
  "expires_at"           TIMESTAMP(3) NOT NULL,
  "revoked_at"           TIMESTAMP(3),
  "last_used_at"         TIMESTAMP(3),
  "created_at"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "McpOAuthGrant_user_id_idx" ON "McpOAuthGrant"("user_id");
CREATE INDEX IF NOT EXISTS "McpOAuthGrant_access_token_prefix_idx" ON "McpOAuthGrant"("access_token_prefix");