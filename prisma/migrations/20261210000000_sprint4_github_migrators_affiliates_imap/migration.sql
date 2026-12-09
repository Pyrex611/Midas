-- Sprint 4: GitHub PR Integration, Creator Partner Affiliates, IMAP Sync, Double Opt-In & Paid Newsletters (Idempotent)

ALTER TABLE "Domain" ADD COLUMN IF NOT EXISTS "imap_config_encrypted" TEXT;
ALTER TABLE "Domain" ADD COLUMN IF NOT EXISTS "imap_last_polled_at" TIMESTAMP(3);

ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "double_opt_in_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "is_paid_only" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "dodo_product_id" TEXT;
ALTER TABLE "Gong" ADD COLUMN IF NOT EXISTS "price_usd_monthly" INTEGER;

ALTER TABLE "NewsletterRecipient" ADD COLUMN IF NOT EXISTS "confirmation_token" TEXT;
ALTER TABLE "NewsletterRecipient" ADD COLUMN IF NOT EXISTS "confirmed_at" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "NewsletterRecipient_confirmation_token_key" ON "NewsletterRecipient"("confirmation_token");

CREATE TABLE IF NOT EXISTS "GitHubConnection" (
  "id"              TEXT PRIMARY KEY,
  "user_id"         UUID NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "auth_type"       TEXT NOT NULL DEFAULT 'PERSONAL_TOKEN',
  "installation_id" TEXT,
  "token_encrypted" TEXT,
  "account_login"   TEXT,
  "selected_repo"   TEXT,
  "default_branch"  TEXT,
  "created_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "ReferralProfile" (
  "id"                   TEXT PRIMARY KEY,
  "user_id"              UUID NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "code"                 TEXT NOT NULL UNIQUE,
  "program_type"         TEXT NOT NULL DEFAULT 'CREATOR_PARTNER',
  "commission_rate_pct"  INTEGER NOT NULL DEFAULT 30,
  "payout_method"        TEXT,
  "payout_details"       TEXT,
  "bonus_credits_earned" INTEGER NOT NULL DEFAULT 0,
  "created_at"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "ReferralConversion" (
  "id"               TEXT PRIMARY KEY,
  "referrer_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "referred_user_id" UUID NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "referral_code"    TEXT NOT NULL,
  "status"           TEXT NOT NULL DEFAULT 'SIGNED_UP',
  "bonus_granted"    BOOLEAN NOT NULL DEFAULT false,
  "created_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "ReferralConversion_referrer_user_id_idx" ON "ReferralConversion"("referrer_user_id");

CREATE TABLE IF NOT EXISTS "PartnerPayoutLedger" (
  "id"                 TEXT PRIMARY KEY,
  "referrer_user_id"   UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "conversion_id"      TEXT NOT NULL REFERENCES "ReferralConversion"("id") ON DELETE CASCADE,
  "dodo_payment_id"    TEXT UNIQUE,
  "gross_amount_cents" INTEGER NOT NULL,
  "commission_cents"   INTEGER NOT NULL,
  "status"             TEXT NOT NULL DEFAULT 'PENDING_CLEARANCE',
  "available_at"       TIMESTAMP(3) NOT NULL,
  "paid_at"            TIMESTAMP(3),
  "created_at"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "PartnerPayoutLedger_referrer_user_id_idx" ON "PartnerPayoutLedger"("referrer_user_id");

INSERT INTO "CronLock" ("name", "locked_at", "updated_at")
VALUES ('imap', NULL, NOW())
ON CONFLICT ("name") DO NOTHING;