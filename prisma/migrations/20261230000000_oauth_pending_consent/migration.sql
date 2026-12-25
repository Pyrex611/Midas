-- Server-side pending OAuth consent: /client-info records the validated request and
-- /approve reads redirect, PKCE challenge and allowed scopes from this row instead of the browser body.
CREATE TABLE IF NOT EXISTS "McpOAuthConsentRequest" (
  "id" TEXT NOT NULL,
  "request_id" TEXT NOT NULL,
  "user_id" UUID NOT NULL,
  "client_id" TEXT NOT NULL,
  "redirect_uri" TEXT NOT NULL,
  "code_challenge" TEXT NOT NULL,
  "code_challenge_method" TEXT NOT NULL DEFAULT 'S256',
  "resource" TEXT,
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "state" TEXT,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "consumed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "McpOAuthConsentRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "McpOAuthConsentRequest_request_id_key" ON "McpOAuthConsentRequest"("request_id");
CREATE INDEX IF NOT EXISTS "McpOAuthConsentRequest_user_id_idx" ON "McpOAuthConsentRequest"("user_id");
CREATE INDEX IF NOT EXISTS "McpOAuthConsentRequest_expires_at_idx" ON "McpOAuthConsentRequest"("expires_at");
DO $$ BEGIN
  ALTER TABLE "McpOAuthConsentRequest" ADD CONSTRAINT "McpOAuthConsentRequest_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
