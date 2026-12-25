-- Automated domain provisioning state: ESP domain id + DNS provider bookkeeping.
-- dns_records already exists on "Domain" and stores the serialized provisioning report.
ALTER TABLE "Domain" ADD COLUMN IF NOT EXISTS "esp_domain_id" TEXT;
ALTER TABLE "Domain" ADD COLUMN IF NOT EXISTS "dns_provider" TEXT;
ALTER TABLE "Domain" ADD COLUMN IF NOT EXISTS "dns_provisioned_at" TIMESTAMP(3);
ALTER TABLE "Domain" ADD COLUMN IF NOT EXISTS "dns_last_checked_at" TIMESTAMP(3);
