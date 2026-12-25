-- OAuth refresh tokens get an explicit expiry and replay history.
-- Existing grants receive a 30-day expiry counted from creation.
ALTER TABLE "McpOAuthGrant" ADD COLUMN IF NOT EXISTS "refresh_expires_at" TIMESTAMP(3);
ALTER TABLE "McpOAuthGrant" ADD COLUMN IF NOT EXISTS "rotated_refresh_token_hashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
UPDATE "McpOAuthGrant"
SET "refresh_expires_at" = "created_at" + INTERVAL '30 days'
WHERE "refresh_expires_at" IS NULL;
