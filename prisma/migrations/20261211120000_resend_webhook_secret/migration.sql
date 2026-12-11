-- Per-domain Resend webhook signing secret (BYO Resend accounts each have their own)
ALTER TABLE "Domain" ADD COLUMN IF NOT EXISTS "resend_webhook_secret_encrypted" TEXT;
