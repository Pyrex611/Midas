-- Newsletter queue items get a dispatch state and provider idempotency key so a worker
-- crash after the ESP accepts a message can never trigger an automatic resend.
ALTER TABLE "NewsletterQueueItem" ADD COLUMN IF NOT EXISTS "idempotency_key" TEXT;
ALTER TABLE "NewsletterQueueItem" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX IF NOT EXISTS "NewsletterQueueItem_idempotency_key_idx" ON "NewsletterQueueItem"("idempotency_key");
