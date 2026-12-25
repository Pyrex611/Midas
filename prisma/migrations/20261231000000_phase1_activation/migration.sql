-- Phase 1 activation: product funnel events (ADR-11) and persistent first-email checklist state.
CREATE TABLE IF NOT EXISTS "ProductEvent" (
  "id" TEXT NOT NULL,
  "user_id" UUID NOT NULL,
  "event" TEXT NOT NULL,
  "source" TEXT,
  "properties" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ProductEvent_event_created_at_idx" ON "ProductEvent"("event", "created_at");
CREATE INDEX IF NOT EXISTS "ProductEvent_user_id_event_idx" ON "ProductEvent"("user_id", "event");
CREATE INDEX IF NOT EXISTS "ProductEvent_created_at_idx" ON "ProductEvent"("created_at");
DO $$ BEGIN
  ALTER TABLE "ProductEvent" ADD CONSTRAINT "ProductEvent_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "UserSettings" ADD COLUMN IF NOT EXISTS "first_email_checklist_dismissed_at" TIMESTAMP(3);
