CREATE TABLE IF NOT EXISTS "ProcessedWebhookEvent" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "event_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProcessedWebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ProcessedWebhookEvent_provider_event_id_key" ON "ProcessedWebhookEvent"("provider", "event_id");
CREATE INDEX IF NOT EXISTS "ProcessedWebhookEvent_created_at_idx" ON "ProcessedWebhookEvent"("created_at");
