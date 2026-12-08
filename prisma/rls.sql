-- =====================================================
-- ROW LEVEL SECURITY POLICIES (Aligned to v3.4 Schema)
-- Locks down Supabase PostgREST public schema across all
-- 35 tables while allowing direct backend Postgres connections
-- (service_role / postgres) to operate normally.
-- =====================================================

ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Subscription" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Domain" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DomainHealthSnapshot" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Sender" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CampaignSender" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CampaignMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CampaignInvite" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Campaign" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Blocklist" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UploadJob" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Lead" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LeadActivityEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Draft" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FollowUpStep" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OutboundEmail" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PendingEmail" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UserSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "KnowledgeBase" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "KnowledgeResource" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Artifact" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ApiKey" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Gong" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NewsletterRecipient" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GongSubscription" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CaptureSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NewsletterBroadcast" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GongMetricDaily" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "NewsletterQueueItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EventTriggerRule" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BehavioralEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PendingEventDispatch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WebhookSubscription" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WebhookDelivery" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "McpOAuthClient" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "McpOAuthAuthorizationCode" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "McpOAuthGrant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GitHubConnection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ReferralProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ReferralConversion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PartnerPayoutLedger" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CronLock" ENABLE ROW LEVEL SECURITY;

-- Drop legacy policies if present
DROP POLICY IF EXISTS "Users can view their own user data" ON "users";
DROP POLICY IF EXISTS "Users can update their own user data" ON "users";

CREATE POLICY "Users can view their own user data"
ON "users"
FOR SELECT
TO authenticated
USING (supabase_auth_id = auth.uid()::text OR id = auth.uid());

CREATE POLICY "Users can update their own user data"
ON "users"
FOR UPDATE
TO authenticated
USING (supabase_auth_id = auth.uid()::text OR id = auth.uid())
WITH CHECK (supabase_auth_id = auth.uid()::text OR id = auth.uid());

-- Auto-enable RLS on future tables
CREATE OR REPLACE FUNCTION auto_enable_rls()
RETURNS EVENT_TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  obj record;
BEGIN
  FOR obj IN
    SELECT * FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table', 'partitioned table')
  LOOP
    IF obj.schema_name = 'public' THEN
      BEGIN
        EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', obj.schema_name, obj.object_name);
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'Failed to enable RLS on %.%: %', obj.schema_name, obj.object_name, SQLERRM;
      END;
    END IF;
  END LOOP;
END;
$$;

DROP EVENT TRIGGER IF EXISTS ensure_rls_on_new_tables;

CREATE EVENT TRIGGER ensure_rls_on_new_tables
ON ddl_command_end
WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
EXECUTE FUNCTION auto_enable_rls();