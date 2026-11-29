-- Outbound Hardening & Multi-Tenant BYO-Mailgun Webhook Key Support (Idempotent)
ALTER TABLE "Domain" ADD COLUMN IF NOT EXISTS "mailgun_webhook_key_encrypted" TEXT;