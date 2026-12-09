-- Sprint 3: Skills, Voice Personas, Anti-Slop, Personal Newsletter Slugs, Signals & Daily Embed Analytics (Idempotent)

ALTER TABLE "UserSettings" ADD COLUMN IF NOT EXISTS "voice_persona" JSONB;
ALTER TABLE "UserSettings" ADD COLUMN IF NOT EXISTS "anti_slop_enabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "UserSettings" ADD COLUMN IF NOT EXISTS "banned_lexicon" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "UserSettings" ADD COLUMN IF NOT EXISTS "default_author_name" TEXT;

ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "voice_persona" JSONB;
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "anti_slop_enabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "banned_lexicon" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "NewsletterBroadcast" ADD COLUMN IF NOT EXISTS "slug" TEXT;
ALTER TABLE "NewsletterBroadcast" ADD COLUMN IF NOT EXISTS "excerpt" TEXT;
ALTER TABLE "NewsletterBroadcast" ADD COLUMN IF NOT EXISTS "seo_description" TEXT;
ALTER TABLE "NewsletterBroadcast" ADD COLUMN IF NOT EXISTS "cover_image_url" TEXT;
ALTER TABLE "NewsletterBroadcast" ADD COLUMN IF NOT EXISTS "delivery_mode" TEXT NOT NULL DEFAULT 'EMAIL_AND_WEB';
ALTER TABLE "NewsletterBroadcast" ADD COLUMN IF NOT EXISTS "is_favorite" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "NewsletterBroadcast" ADD COLUMN IF NOT EXISTS "scheduled_for" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "NewsletterBroadcast_gong_id_slug_key" ON "NewsletterBroadcast"("gong_id", "slug");
CREATE INDEX IF NOT EXISTS "NewsletterBroadcast_status_scheduled_for_idx" ON "NewsletterBroadcast"("status", "scheduled_for");

ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "signal_data" JSONB;
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "custom_attributes" JSONB;
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "last_signal_at" TIMESTAMP(3);

ALTER TABLE "Draft" ADD COLUMN IF NOT EXISTS "personalization_tier" TEXT NOT NULL DEFAULT 'STANDARD';

CREATE TABLE IF NOT EXISTS "GongMetricDaily" (
  "id"           TEXT PRIMARY KEY,
  "gong_id"      TEXT NOT NULL REFERENCES "Gong"("id") ON DELETE CASCADE,
  "metric_date"  TEXT NOT NULL,
  "impressions"  INTEGER NOT NULL DEFAULT 0,
  "modal_opens"  INTEGER NOT NULL DEFAULT 0,
  "step1_starts" INTEGER NOT NULL DEFAULT 0,
  "completions"  INTEGER NOT NULL DEFAULT 0,
  "created_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "GongMetricDaily_gong_id_metric_date_key" ON "GongMetricDaily"("gong_id", "metric_date");
CREATE INDEX IF NOT EXISTS "GongMetricDaily_gong_id_idx" ON "GongMetricDaily"("gong_id");