-- Stable per-row dispatch key so provider retries can never create a second send.
ALTER TABLE "PendingEmail" ADD COLUMN IF NOT EXISTS "idempotency_key" TEXT;
ALTER TABLE "OutboundEmail" ADD COLUMN IF NOT EXISTS "idempotency_key" TEXT;

CREATE INDEX IF NOT EXISTS "PendingEmail_idempotencyKey_idx" ON "PendingEmail"("idempotency_key");
CREATE INDEX IF NOT EXISTS "OutboundEmail_idempotencyKey_idx" ON "OutboundEmail"("idempotency_key");
