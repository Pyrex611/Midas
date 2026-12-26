-- Phase 3: adaptive artifact render records, scoped suppression, sequences, consent audit trail.

ALTER TABLE "ArtifactEvent" ADD COLUMN IF NOT EXISTS "render_hash" TEXT;
ALTER TABLE "ArtifactEvent" ADD COLUMN IF NOT EXISTS "rendered_content" TEXT;
ALTER TABLE "ArtifactEvent" ADD COLUMN IF NOT EXISTS "render_values" JSONB;

ALTER TABLE "Blocklist" ADD COLUMN IF NOT EXISTS "scope" TEXT NOT NULL DEFAULT 'all';
ALTER TABLE "Blocklist" ADD COLUMN IF NOT EXISTS "reason" TEXT;
ALTER TABLE "Blocklist" DROP CONSTRAINT IF EXISTS "Blocklist_user_id_pattern_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Blocklist_user_id_pattern_scope_key" ON "Blocklist"("user_id", "pattern", "scope");
CREATE INDEX IF NOT EXISTS "Blocklist_user_id_idx" ON "Blocklist"("user_id");

ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "consent_text" TEXT;

CREATE TABLE IF NOT EXISTS "GongSequenceStep" (
  "id" TEXT NOT NULL,
  "user_id" UUID NOT NULL,
  "gong_id" TEXT NOT NULL,
  "artifact_id" TEXT,
  "order" INTEGER NOT NULL,
  "delay_hours" INTEGER NOT NULL DEFAULT 24,
  "subject" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "template_style" TEXT,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GongSequenceStep_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "GongSequenceStep_gong_id_order_idx" ON "GongSequenceStep"("gong_id", "order");
CREATE INDEX IF NOT EXISTS "GongSequenceStep_user_id_idx" ON "GongSequenceStep"("user_id");
DO $$ BEGIN
  ALTER TABLE "GongSequenceStep" ADD CONSTRAINT "GongSequenceStep_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "GongSequenceStep" ADD CONSTRAINT "GongSequenceStep_gong_id_fkey" FOREIGN KEY ("gong_id") REFERENCES "Gong"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "GongSequenceStep" ADD CONSTRAINT "GongSequenceStep_artifact_id_fkey" FOREIGN KEY ("artifact_id") REFERENCES "Artifact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "SequenceDelivery" (
  "id" TEXT NOT NULL,
  "user_id" UUID NOT NULL,
  "subscription_id" TEXT NOT NULL,
  "step_id" TEXT,
  "recipient_id" TEXT NOT NULL,
  "due_at" TIMESTAMP(3) NOT NULL,
  "sent_at" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "skip_reason" TEXT,
  "error" TEXT,
  "idempotency_key" TEXT,
  "opened_at" TIMESTAMP(3),
  "clicked_at" TIMESTAMP(3),
  "click_count" INTEGER NOT NULL DEFAULT 0,
  "unsubscribed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SequenceDelivery_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SequenceDelivery_subscription_id_step_id_key" ON "SequenceDelivery"("subscription_id", "step_id");
CREATE UNIQUE INDEX IF NOT EXISTS "SequenceDelivery_idempotency_key_key" ON "SequenceDelivery"("idempotency_key");
CREATE INDEX IF NOT EXISTS "SequenceDelivery_status_due_at_idx" ON "SequenceDelivery"("status", "due_at");
CREATE INDEX IF NOT EXISTS "SequenceDelivery_user_id_idx" ON "SequenceDelivery"("user_id");
CREATE INDEX IF NOT EXISTS "SequenceDelivery_step_id_idx" ON "SequenceDelivery"("step_id");
CREATE INDEX IF NOT EXISTS "SequenceDelivery_recipient_id_idx" ON "SequenceDelivery"("recipient_id");
DO $$ BEGIN
  ALTER TABLE "SequenceDelivery" ADD CONSTRAINT "SequenceDelivery_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "SequenceDelivery" ADD CONSTRAINT "SequenceDelivery_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "GongSubscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "SequenceDelivery" ADD CONSTRAINT "SequenceDelivery_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "GongSequenceStep"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "SequenceDelivery" ADD CONSTRAINT "SequenceDelivery_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "NewsletterRecipient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "ConsentRecord" (
  "id" TEXT NOT NULL,
  "user_id" UUID NOT NULL,
  "gong_id" TEXT,
  "recipient_id" TEXT,
  "email" TEXT NOT NULL,
  "phone" TEXT,
  "consent_text" TEXT,
  "source" TEXT NOT NULL,
  "form_fields" JSONB,
  "ip_hash" TEXT,
  "user_agent" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ConsentRecord_user_id_email_idx" ON "ConsentRecord"("user_id", "email");
CREATE INDEX IF NOT EXISTS "ConsentRecord_gong_id_created_at_idx" ON "ConsentRecord"("gong_id", "created_at");
CREATE INDEX IF NOT EXISTS "ConsentRecord_recipient_id_idx" ON "ConsentRecord"("recipient_id");
DO $$ BEGIN
  ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_gong_id_fkey" FOREIGN KEY ("gong_id") REFERENCES "Gong"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "NewsletterRecipient"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
