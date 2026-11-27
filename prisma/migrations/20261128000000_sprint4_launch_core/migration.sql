-- Consolidated Sprint Phase 1 & Phase 2 Schema Migration (Idempotent)

-- 1. Gong Extensions (Publishable Keys, Origins, Palette, Cart Recovery, Archives)
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "publishable_key" TEXT;
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "allowed_origins" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "show_midas_branding" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "archive_enabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "cart_recovery_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "cart_recovery_mode" TEXT NOT NULL DEFAULT 'default';
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "cart_recovery_delay_minutes" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "cart_recovery_subject" TEXT;
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "cart_recovery_body" TEXT;
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "theme_mode" TEXT NOT NULL DEFAULT 'custom';
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "bg_color" TEXT NOT NULL DEFAULT '#FFFFFF';
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "text_color" TEXT NOT NULL DEFAULT '#1F1124';
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "button_text_color" TEXT;

UPDATE "Gong"
SET "publishable_key" = 'midas_pk_' || md5("id" || "user_id"::text || clock_timestamp()::text || random()::text)
WHERE "publishable_key" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "Gong_publishable_key_key" ON "Gong"("publishable_key");

-- 2. UserSettings, Broadcast, Lead & Campaign Extensions
ALTER TABLE "UserSettings" ADD COLUMN IF NOT EXISTS "public_handle" TEXT;
ALTER TABLE "UserSettings" ADD COLUMN IF NOT EXISTS "digest_enabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "UserSettings" ADD COLUMN IF NOT EXISTS "last_digest_sent_at" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "UserSettings_public_handle_key" ON "UserSettings"("public_handle");

ALTER TABLE "NewsletterBroadcast" ADD COLUMN IF NOT EXISTS "is_public_archive" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "timezone" TEXT;
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "engaged_via_newsletter" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Campaign" ADD COLUMN IF NOT EXISTS "use_recipient_timezone" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Campaign" ADD COLUMN IF NOT EXISTS "pause_on_newsletter_signup" BOOLEAN NOT NULL DEFAULT true;

-- 3. Multi-Gong Subscription Table + Backfill
CREATE TABLE IF NOT EXISTS "GongSubscription" (
  "id"           TEXT PRIMARY KEY,
  "gong_id"      TEXT NOT NULL REFERENCES "Gong"("id") ON DELETE CASCADE,
  "recipient_id" TEXT NOT NULL REFERENCES "NewsletterRecipient"("id") ON DELETE CASCADE,
  "cadence"      TEXT NOT NULL DEFAULT 'weekly',
  "status"       TEXT NOT NULL DEFAULT 'SUBSCRIBED',
  "created_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "GongSubscription_gong_id_recipient_id_key" ON "GongSubscription"("gong_id", "recipient_id");
CREATE INDEX IF NOT EXISTS "GongSubscription_recipient_id_idx" ON "GongSubscription"("recipient_id");

INSERT INTO "GongSubscription" ("id", "gong_id", "recipient_id", "cadence", "status")
SELECT
  'gsub_' || substr(md5("id" || "gong_id"), 1, 20),
  "gong_id",
  "id",
  COALESCE("cadence", 'weekly'),
  CASE WHEN "status" = 'SUBSCRIBED' THEN 'SUBSCRIBED' ELSE 'UNSUBSCRIBED' END
FROM "NewsletterRecipient"
WHERE "gong_id" IS NOT NULL
ON CONFLICT ("gong_id", "recipient_id") DO NOTHING;

-- 4. Partial Capture & Cart Recovery Sessions
CREATE TABLE IF NOT EXISTS "CaptureSession" (
  "id"               TEXT PRIMARY KEY,
  "user_id"          UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "gong_id"          TEXT NOT NULL REFERENCES "Gong"("id") ON DELETE CASCADE,
  "client_token"     TEXT NOT NULL,
  "email"            TEXT NOT NULL,
  "partial_data"     JSONB,
  "status"           TEXT NOT NULL DEFAULT 'INCOMPLETE',
  "resume_token"     TEXT NOT NULL UNIQUE,
  "recovery_sent_at" TIMESTAMP(3),
  "completed_at"     TIMESTAMP(3),
  "last_touched_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "CaptureSession_gong_id_client_token_key" ON "CaptureSession"("gong_id", "client_token");
CREATE INDEX IF NOT EXISTS "CaptureSession_status_last_touched_at_idx" ON "CaptureSession"("status", "last_touched_at");
CREATE INDEX IF NOT EXISTS "CaptureSession_user_id_email_idx" ON "CaptureSession"("user_id", "email");

-- 5. Behavioral / Transactional Event Engine
CREATE TABLE IF NOT EXISTS "EventTriggerRule" (
  "id"                 TEXT PRIMARY KEY,
  "user_id"            UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name"               TEXT NOT NULL,
  "event_name"         TEXT NOT NULL,
  "action_type"        TEXT NOT NULL DEFAULT 'SEND_TRANSACTIONAL',
  "delay_minutes"      INTEGER NOT NULL DEFAULT 0,
  "template_subject"   TEXT,
  "template_body"      TEXT,
  "template_style"     TEXT NOT NULL DEFAULT 'card',
  "sender_id"          TEXT REFERENCES "Sender"("id") ON DELETE SET NULL,
  "target_campaign_id" TEXT REFERENCES "Campaign"("id") ON DELETE SET NULL,
  "target_gong_id"     TEXT REFERENCES "Gong"("id") ON DELETE SET NULL,
  "conditions_json"    JSONB,
  "is_active"          BOOLEAN NOT NULL DEFAULT true,
  "created_at"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EventTriggerRule_user_id_event_name_idx" ON "EventTriggerRule"("user_id", "event_name");

CREATE TABLE IF NOT EXISTS "BehavioralEvent" (
  "id"              TEXT PRIMARY KEY,
  "user_id"         UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "email"           TEXT NOT NULL,
  "event_name"      TEXT NOT NULL,
  "properties"      JSONB,
  "idempotency_key" TEXT,
  "status"          TEXT NOT NULL DEFAULT 'PROCESSED',
  "error"           TEXT,
  "processed_at"    TIMESTAMP(3),
  "created_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "BehavioralEvent_user_id_idempotency_key_key" ON "BehavioralEvent"("user_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "BehavioralEvent_user_id_event_name_created_at_idx" ON "BehavioralEvent"("user_id", "event_name", "created_at");

CREATE TABLE IF NOT EXISTS "PendingEventDispatch" (
  "id"                  TEXT PRIMARY KEY,
  "user_id"             UUID NOT NULL,
  "rule_id"             TEXT NOT NULL REFERENCES "EventTriggerRule"("id") ON DELETE CASCADE,
  "behavioral_event_id" TEXT NOT NULL REFERENCES "BehavioralEvent"("id") ON DELETE CASCADE,
  "email"               TEXT NOT NULL,
  "scheduled_at"        TIMESTAMP(3) NOT NULL,
  "status"              TEXT NOT NULL DEFAULT 'PENDING',
  "error"               TEXT,
  "created_at"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "PendingEventDispatch_status_scheduled_at_idx" ON "PendingEventDispatch"("status", "scheduled_at");