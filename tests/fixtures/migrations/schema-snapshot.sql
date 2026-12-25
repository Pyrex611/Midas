-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "CampaignRole" AS ENUM ('OWNER', 'EDITOR', 'VIEWER');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT,
    "email" TEXT NOT NULL,
    "password" TEXT,
    "clerk_id" TEXT,
    "supabase_auth_id" TEXT,
    "is_admin" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "plan" TEXT NOT NULL DEFAULT 'SCOUT',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "billing_cycle" TEXT NOT NULL DEFAULT 'monthly',
    "dodo_customer_id" TEXT,
    "dodo_subscription_id" TEXT,
    "current_period_start" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "current_period_end" TIMESTAMP(3),
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "ai_credits_used" INTEGER NOT NULL DEFAULT 0,
    "emails_sent_this_month" INTEGER NOT NULL DEFAULT 0,
    "period_reset_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Domain" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "domain_name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending_setup',
    "esp_provider" TEXT NOT NULL DEFAULT 'mailgun',
    "dkimStatus" BOOLEAN NOT NULL DEFAULT false,
    "spfStatus" BOOLEAN NOT NULL DEFAULT false,
    "mxStatus" BOOLEAN NOT NULL DEFAULT false,
    "trackingStatus" BOOLEAN NOT NULL DEFAULT false,
    "dnsRecords" TEXT,
    "esp_domain_id" TEXT,
    "dns_provider" TEXT,
    "dns_provisioned_at" TIMESTAMP(3),
    "dns_last_checked_at" TIMESTAMP(3),
    "mailgun_api_key_encrypted" TEXT,
    "mailgun_webhook_key_encrypted" TEXT,
    "resend_webhook_secret_encrypted" TEXT,
    "smtp_config_encrypted" TEXT,
    "imap_config_encrypted" TEXT,
    "imap_last_polled_at" TIMESTAMP(3),
    "mailgun_region" TEXT,
    "tracking_domain" TEXT,
    "tracking_hostname_status" TEXT,
    "send_test_passed_at" TIMESTAMP(3),
    "receiving_test_code" TEXT,
    "receiving_test_address" TEXT,
    "receiving_confirmed_at" TIMESTAMP(3),
    "bounce_count" INTEGER NOT NULL DEFAULT 0,
    "reply_count" INTEGER NOT NULL DEFAULT 0,
    "bounceRate" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "complaintRate" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "route_id" TEXT,
    "bimi_enabled" BOOLEAN NOT NULL DEFAULT false,
    "bimi_svg_url" TEXT,
    "bimi_vmc_url" TEXT,
    "dmarc_policy" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Domain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DomainHealthSnapshot" (
    "id" TEXT NOT NULL,
    "domain_id" TEXT NOT NULL,
    "snapshot_date" TEXT NOT NULL,
    "sent_count" INTEGER NOT NULL DEFAULT 0,
    "raw_open_count" INTEGER NOT NULL DEFAULT 0,
    "human_open_count" INTEGER NOT NULL DEFAULT 0,
    "click_count" INTEGER NOT NULL DEFAULT 0,
    "reply_count" INTEGER NOT NULL DEFAULT 0,
    "bounce_count" INTEGER NOT NULL DEFAULT 0,
    "complaint_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DomainHealthSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sender" (
    "id" TEXT NOT NULL,
    "domain_id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "local_part" TEXT NOT NULL,
    "display_name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "warmup_day" INTEGER NOT NULL DEFAULT 1,
    "daily_limit" INTEGER NOT NULL DEFAULT 20,
    "sent_count_today" INTEGER NOT NULL DEFAULT 0,
    "last_sent_reset" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_dispatched_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Sender_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignSender" (
    "id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampaignSender_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignMember" (
    "id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "CampaignRole" NOT NULL DEFAULT 'EDITOR',
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampaignMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CampaignInvite" (
    "id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "sender_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "CampaignRole" NOT NULL DEFAULT 'EDITOR',
    "token" TEXT NOT NULL,
    "accepted" BOOLEAN NOT NULL DEFAULT false,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampaignInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "context" TEXT,
    "reference" TEXT,
    "sender_name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "last_domain_index" INTEGER NOT NULL DEFAULT 0,
    "auto_reply_enabled" BOOLEAN NOT NULL DEFAULT false,
    "send_hour_utc" INTEGER NOT NULL DEFAULT 9,
    "active_start_hour" INTEGER,
    "active_end_hour" INTEGER,
    "timezone" TEXT,
    "use_recipient_timezone" BOOLEAN NOT NULL DEFAULT false,
    "pause_on_newsletter_signup" BOOLEAN NOT NULL DEFAULT true,
    "objective" TEXT,
    "target_tool" TEXT,
    "extended_objective" TEXT,
    "knowledge_base_id" TEXT,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Blocklist" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "pattern" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Blocklist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UploadJob" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "filename" TEXT NOT NULL,
    "blobUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "validLeads" INTEGER NOT NULL DEFAULT 0,
    "catchAllLeads" INTEGER NOT NULL DEFAULT 0,
    "invalidLeads" INTEGER NOT NULL DEFAULT 0,
    "blockedLeads" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "verificationId" TEXT,
    "verify_emails" BOOLEAN NOT NULL DEFAULT false,
    "pendingRows" TEXT,
    "column_mapping" TEXT,
    "campaign_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UploadJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lead" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "company" TEXT,
    "position" TEXT,
    "timezone" TEXT,
    "signal_data" JSONB,
    "custom_attributes" JSONB,
    "last_signal_at" TIMESTAMP(3),
    "engaged_via_newsletter" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "outreach_status" TEXT,
    "verification_status" TEXT NOT NULL DEFAULT 'UNVERIFIED',
    "unsubscribe_token" TEXT,
    "enriched_data" JSONB,
    "enriched_at" TIMESTAMP(3),
    "campaign_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadActivityEvent" (
    "id" TEXT NOT NULL,
    "lead_id" TEXT NOT NULL,
    "campaign_id" TEXT,
    "event_type" TEXT NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadActivityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Draft" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "tone" TEXT NOT NULL,
    "use_case" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "campaign_id" TEXT,
    "lead_id" TEXT,
    "is_reply_draft" BOOLEAN NOT NULL DEFAULT false,
    "step_number" INTEGER,
    "personalization_tier" TEXT NOT NULL DEFAULT 'STANDARD',
    "sent_count" INTEGER NOT NULL DEFAULT 0,
    "reply_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Draft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FollowUpStep" (
    "id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "stepNumber" INTEGER NOT NULL,
    "delayDays" INTEGER NOT NULL,
    "draft_id" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowUpStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboundEmail" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "domain_id" TEXT,
    "sender_id" TEXT,
    "lead_id" TEXT NOT NULL,
    "campaign_id" TEXT,
    "draft_id" TEXT,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "error" TEXT,
    "delivered_at" TIMESTAMP(3),
    "opened_at" TIMESTAMP(3),
    "clicked_at" TIMESTAMP(3),
    "bounced_at" TIMESTAMP(3),
    "spam_complaint" BOOLEAN NOT NULL DEFAULT false,
    "replied_at" TIMESTAMP(3),
    "reply_text" TEXT,
    "reply_to_id" TEXT,
    "is_incoming" BOOLEAN NOT NULL DEFAULT false,
    "message_id" TEXT,
    "references" TEXT,
    "in_reply_to" TEXT,
    "from_address" TEXT,
    "to_address" TEXT,
    "sentiment" TEXT,
    "intent" TEXT,
    "analysis" TEXT,
    "idempotency_key" TEXT,

    CONSTRAINT "OutboundEmail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PendingEmail" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "domain_id" TEXT,
    "campaign_id" TEXT NOT NULL,
    "lead_id" TEXT NOT NULL,
    "draft_id" TEXT,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "in_reply_to" TEXT,
    "scheduled_at" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "idempotency_key" TEXT,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 2,
    "preferred_sender_id" TEXT,

    CONSTRAINT "PendingEmail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSettings" (
    "user_id" UUID NOT NULL,
    "send_limit" INTEGER,
    "send_period" TEXT,
    "company_name" TEXT,
    "physical_address" TEXT,
    "custom_opt_out_text" TEXT,
    "public_handle" TEXT,
    "digest_enabled" BOOLEAN NOT NULL DEFAULT true,
    "voice_persona" JSONB,
    "anti_slop_enabled" BOOLEAN NOT NULL DEFAULT true,
    "banned_lexicon" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "default_author_name" TEXT,
    "last_digest_sent_at" TIMESTAMP(3),
    "onboarding_persona" TEXT,
    "onboarding_completed_at" TIMESTAMP(3),
    "ai_provider" TEXT,
    "ai_model" TEXT,
    "ai_api_key_encrypted" TEXT,
    "ai_gateway_url" TEXT,
    "ai_integrations" JSONB,
    "brand_color_hex" TEXT,
    "brand_initials" TEXT,
    "logo_url" TEXT,
    "branding_enabled" BOOLEAN NOT NULL DEFAULT false,
    "dedicated_newsletter_sender_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserSettings_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "KnowledgeBase" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeBase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KnowledgeResource" (
    "id" TEXT NOT NULL,
    "knowledge_base_id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "source_type" TEXT NOT NULL DEFAULT 'TEXT',
    "source_url" TEXT,
    "file_url" TEXT,
    "mime_type" TEXT,
    "content" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeResource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Artifact" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "campaign_id" TEXT,
    "gong_id" TEXT,
    "broadcast_id" TEXT,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "usage_prompt" TEXT,
    "type" TEXT NOT NULL DEFAULT 'LINK',
    "attachment_mode" TEXT NOT NULL DEFAULT 'LINK',
    "is_one_time" BOOLEAN NOT NULL DEFAULT false,
    "url" TEXT NOT NULL,
    "mime_type" TEXT,
    "size_bytes" INTEGER,
    "kind" TEXT NOT NULL DEFAULT 'LINK',
    "storage_path" TEXT,
    "mode" TEXT NOT NULL DEFAULT 'STATIC',
    "template_body" TEXT,
    "defaults" JSONB,
    "format" TEXT NOT NULL DEFAULT 'WEB',
    "scan_status" TEXT NOT NULL DEFAULT 'CLEAN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Artifact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArtifactEvent" (
    "id" TEXT NOT NULL,
    "artifact_id" TEXT NOT NULL,
    "lead_id" TEXT,
    "recipient_id" TEXT,
    "type" TEXT NOT NULL,
    "ip_hash" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtifactEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApiKey" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "key_prefix" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY['*']::TEXT[],
    "last_used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApiKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Gong" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "cadence" TEXT NOT NULL DEFAULT 'weekly',
    "template_style" TEXT NOT NULL DEFAULT 'card',
    "dedicated_sender_id" TEXT,
    "knowledge_base_id" TEXT,
    "publishable_key" TEXT,
    "allowed_origins" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "show_midas_branding" BOOLEAN NOT NULL DEFAULT true,
    "archive_enabled" BOOLEAN NOT NULL DEFAULT true,
    "double_opt_in_enabled" BOOLEAN NOT NULL DEFAULT false,
    "is_paid_only" BOOLEAN NOT NULL DEFAULT false,
    "dodo_product_id" TEXT,
    "price_usd_monthly" INTEGER,
    "voice_persona" JSONB,
    "anti_slop_enabled" BOOLEAN NOT NULL DEFAULT true,
    "banned_lexicon" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "welcome_email_enabled" BOOLEAN NOT NULL DEFAULT false,
    "welcome_subject" TEXT,
    "welcome_body" TEXT,
    "cart_recovery_enabled" BOOLEAN NOT NULL DEFAULT false,
    "cart_recovery_mode" TEXT NOT NULL DEFAULT 'default',
    "cart_recovery_delay_minutes" INTEGER NOT NULL DEFAULT 30,
    "cart_recovery_subject" TEXT,
    "cart_recovery_body" TEXT,
    "embed_theme" TEXT NOT NULL DEFAULT 'minimal',
    "theme_mode" TEXT NOT NULL DEFAULT 'custom',
    "accent_color" TEXT NOT NULL DEFAULT '#4A2559',
    "bg_color" TEXT NOT NULL DEFAULT '#FFFFFF',
    "text_color" TEXT NOT NULL DEFAULT '#1F1124',
    "button_text_color" TEXT,
    "headline" TEXT NOT NULL DEFAULT 'Join our newsletter',
    "subheadline" TEXT NOT NULL DEFAULT 'Get the latest updates delivered to your inbox.',
    "button_text" TEXT NOT NULL DEFAULT 'Subscribe',
    "success_message" TEXT NOT NULL DEFAULT 'Thank you for subscribing!',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Gong_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NewsletterRecipient" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "gong_id" TEXT,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "cadence" TEXT NOT NULL DEFAULT 'weekly',
    "status" TEXT NOT NULL DEFAULT 'SUBSCRIBED',
    "source" TEXT NOT NULL DEFAULT 'ui',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "metadata" JSONB,
    "unsubscribe_token" TEXT,
    "confirmation_token" TEXT,
    "confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NewsletterRecipient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GongSubscription" (
    "id" TEXT NOT NULL,
    "gong_id" TEXT NOT NULL,
    "recipient_id" TEXT NOT NULL,
    "cadence" TEXT NOT NULL DEFAULT 'weekly',
    "status" TEXT NOT NULL DEFAULT 'SUBSCRIBED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GongSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaptureSession" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "gong_id" TEXT NOT NULL,
    "client_token" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "partial_data" JSONB,
    "status" TEXT NOT NULL DEFAULT 'INCOMPLETE',
    "resume_token" TEXT NOT NULL,
    "recovery_sent_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "last_touched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CaptureSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NewsletterBroadcast" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "gong_id" TEXT,
    "knowledge_base_id" TEXT,
    "subject" TEXT NOT NULL,
    "slug" TEXT,
    "excerpt" TEXT,
    "seo_description" TEXT,
    "cover_image_url" TEXT,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "delivery_mode" TEXT NOT NULL DEFAULT 'EMAIL_AND_WEB',
    "is_favorite" BOOLEAN NOT NULL DEFAULT false,
    "scheduled_for" TIMESTAMP(3),
    "template_style" TEXT NOT NULL DEFAULT 'card',
    "is_public_archive" BOOLEAN NOT NULL DEFAULT true,
    "tag_filter" TEXT,
    "queued_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NewsletterBroadcast_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GongMetricDaily" (
    "id" TEXT NOT NULL,
    "gong_id" TEXT NOT NULL,
    "metric_date" TEXT NOT NULL,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "modal_opens" INTEGER NOT NULL DEFAULT 0,
    "step1_starts" INTEGER NOT NULL DEFAULT 0,
    "completions" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GongMetricDaily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NewsletterQueueItem" (
    "id" TEXT NOT NULL,
    "broadcast_id" TEXT NOT NULL,
    "recipient_id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "idempotency_key" TEXT,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NewsletterQueueItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventTriggerRule" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "event_name" TEXT NOT NULL,
    "action_type" TEXT NOT NULL DEFAULT 'SEND_TRANSACTIONAL',
    "delay_minutes" INTEGER NOT NULL DEFAULT 0,
    "template_subject" TEXT,
    "template_body" TEXT,
    "template_style" TEXT NOT NULL DEFAULT 'card',
    "sender_id" TEXT,
    "target_campaign_id" TEXT,
    "target_gong_id" TEXT,
    "conditions_json" JSONB,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventTriggerRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BehavioralEvent" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "event_name" TEXT NOT NULL,
    "properties" JSONB,
    "idempotency_key" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PROCESSED',
    "error" TEXT,
    "processed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BehavioralEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PendingEventDispatch" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "rule_id" TEXT NOT NULL,
    "behavioral_event_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "scheduled_at" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PendingEventDispatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ToolApproval" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "tool_name" TEXT NOT NULL,
    "args_hash" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ToolApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentJob" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "input" JSONB NOT NULL,
    "result" JSONB,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "user_agent" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'INFO',
    "link" TEXT,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookSubscription" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "target_url" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "events" TEXT[] DEFAULT ARRAY['*']::TEXT[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebhookSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookDelivery" (
    "id" TEXT NOT NULL,
    "subscription_id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status_code" INTEGER,
    "response_body" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'DELIVERED',
    "duration_ms" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "McpOAuthClient" (
    "id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "client_name" TEXT NOT NULL,
    "redirect_uris" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "token_endpoint_auth_method" TEXT NOT NULL DEFAULT 'none',
    "cimd_url" TEXT,
    "is_dynamic" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "McpOAuthClient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "McpOAuthAuthorizationCode" (
    "id" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "redirect_uri" TEXT NOT NULL,
    "code_challenge" TEXT NOT NULL,
    "code_challenge_method" TEXT NOT NULL DEFAULT 'S256',
    "resource" TEXT,
    "scopes" TEXT[] DEFAULT ARRAY['*']::TEXT[],
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "McpOAuthAuthorizationCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "McpOAuthConsentRequest" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "client_id" TEXT NOT NULL,
    "redirect_uri" TEXT NOT NULL,
    "code_challenge" TEXT NOT NULL,
    "code_challenge_method" TEXT NOT NULL DEFAULT 'S256',
    "resource" TEXT,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "state" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "McpOAuthConsentRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "McpOAuthGrant" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "client_id" TEXT NOT NULL,
    "client_name" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY['*']::TEXT[],
    "resource" TEXT,
    "access_token_prefix" TEXT NOT NULL,
    "access_token_hash" TEXT NOT NULL,
    "refresh_token_prefix" TEXT NOT NULL,
    "refresh_token_hash" TEXT NOT NULL,
    "refresh_expires_at" TIMESTAMP(3),
    "rotated_refresh_token_hashes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "last_used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "McpOAuthGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GitHubConnection" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "auth_type" TEXT NOT NULL DEFAULT 'PERSONAL_TOKEN',
    "installation_id" TEXT,
    "token_encrypted" TEXT,
    "account_login" TEXT,
    "selected_repo" TEXT,
    "default_branch" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GitHubConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferralProfile" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "program_type" TEXT NOT NULL DEFAULT 'CREATOR_PARTNER',
    "commission_rate_pct" INTEGER NOT NULL DEFAULT 30,
    "payout_method" TEXT,
    "payout_details" TEXT,
    "bonus_credits_earned" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReferralProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferralConversion" (
    "id" TEXT NOT NULL,
    "referrer_user_id" UUID NOT NULL,
    "referred_user_id" UUID NOT NULL,
    "referral_code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SIGNED_UP',
    "bonus_granted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReferralConversion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerPayoutLedger" (
    "id" TEXT NOT NULL,
    "referrer_user_id" UUID NOT NULL,
    "conversion_id" TEXT NOT NULL,
    "dodo_payment_id" TEXT,
    "gross_amount_cents" INTEGER NOT NULL,
    "commission_cents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_CLEARANCE',
    "available_at" TIMESTAMP(3) NOT NULL,
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerPayoutLedger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CronLock" (
    "name" TEXT NOT NULL,
    "locked_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CronLock_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_clerk_id_key" ON "users"("clerk_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_supabase_auth_id_key" ON "users"("supabase_auth_id");

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_user_id_key" ON "Subscription"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_dodo_subscription_id_key" ON "Subscription"("dodo_subscription_id");

-- CreateIndex
CREATE UNIQUE INDEX "Domain_domain_name_key" ON "Domain"("domain_name");

-- CreateIndex
CREATE INDEX "Domain_user_id_idx" ON "Domain"("user_id");

-- CreateIndex
CREATE INDEX "DomainHealthSnapshot_domain_id_idx" ON "DomainHealthSnapshot"("domain_id");

-- CreateIndex
CREATE UNIQUE INDEX "DomainHealthSnapshot_domain_id_snapshot_date_key" ON "DomainHealthSnapshot"("domain_id", "snapshot_date");

-- CreateIndex
CREATE INDEX "Sender_user_id_idx" ON "Sender"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "Sender_domain_id_local_part_key" ON "Sender"("domain_id", "local_part");

-- CreateIndex
CREATE UNIQUE INDEX "CampaignSender_campaign_id_sender_id_key" ON "CampaignSender"("campaign_id", "sender_id");

-- CreateIndex
CREATE INDEX "CampaignMember_user_id_idx" ON "CampaignMember"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "CampaignMember_campaign_id_user_id_key" ON "CampaignMember"("campaign_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "CampaignInvite_token_key" ON "CampaignInvite"("token");

-- CreateIndex
CREATE INDEX "CampaignInvite_email_idx" ON "CampaignInvite"("email");

-- CreateIndex
CREATE INDEX "Campaign_user_id_idx" ON "Campaign"("user_id");

-- CreateIndex
CREATE INDEX "Campaign_knowledge_base_id_idx" ON "Campaign"("knowledge_base_id");

-- CreateIndex
CREATE UNIQUE INDEX "Blocklist_user_id_pattern_key" ON "Blocklist"("user_id", "pattern");

-- CreateIndex
CREATE INDEX "UploadJob_user_id_idx" ON "UploadJob"("user_id");

-- CreateIndex
CREATE INDEX "UploadJob_status_idx" ON "UploadJob"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_unsubscribe_token_key" ON "Lead"("unsubscribe_token");

-- CreateIndex
CREATE INDEX "Lead_user_id_idx" ON "Lead"("user_id");

-- CreateIndex
CREATE INDEX "Lead_campaign_id_idx" ON "Lead"("campaign_id");

-- CreateIndex
CREATE INDEX "Lead_status_idx" ON "Lead"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_user_id_email_key" ON "Lead"("user_id", "email");

-- CreateIndex
CREATE INDEX "LeadActivityEvent_lead_id_event_type_idx" ON "LeadActivityEvent"("lead_id", "event_type");

-- CreateIndex
CREATE INDEX "LeadActivityEvent_campaign_id_created_at_idx" ON "LeadActivityEvent"("campaign_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "FollowUpStep_campaign_id_stepNumber_key" ON "FollowUpStep"("campaign_id", "stepNumber");

-- CreateIndex
CREATE INDEX "OutboundEmail_user_id_idx" ON "OutboundEmail"("user_id");

-- CreateIndex
CREATE INDEX "OutboundEmail_campaign_id_idx" ON "OutboundEmail"("campaign_id");

-- CreateIndex
CREATE INDEX "OutboundEmail_lead_id_idx" ON "OutboundEmail"("lead_id");

-- CreateIndex
CREATE INDEX "OutboundEmail_message_id_idx" ON "OutboundEmail"("message_id");

-- CreateIndex
CREATE INDEX "OutboundEmail_sender_id_idx" ON "OutboundEmail"("sender_id");

-- CreateIndex
CREATE INDEX "OutboundEmail_idempotency_key_idx" ON "OutboundEmail"("idempotency_key");

-- CreateIndex
CREATE INDEX "PendingEmail_status_scheduled_at_idx" ON "PendingEmail"("status", "scheduled_at");

-- CreateIndex
CREATE INDEX "PendingEmail_user_id_idx" ON "PendingEmail"("user_id");

-- CreateIndex
CREATE INDEX "PendingEmail_campaign_id_idx" ON "PendingEmail"("campaign_id");

-- CreateIndex
CREATE INDEX "PendingEmail_lead_id_idx" ON "PendingEmail"("lead_id");

-- CreateIndex
CREATE INDEX "PendingEmail_idempotency_key_idx" ON "PendingEmail"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "UserSettings_public_handle_key" ON "UserSettings"("public_handle");

-- CreateIndex
CREATE INDEX "KnowledgeBase_user_id_idx" ON "KnowledgeBase"("user_id");

-- CreateIndex
CREATE INDEX "KnowledgeResource_knowledge_base_id_idx" ON "KnowledgeResource"("knowledge_base_id");

-- CreateIndex
CREATE INDEX "KnowledgeResource_user_id_idx" ON "KnowledgeResource"("user_id");

-- CreateIndex
CREATE INDEX "Artifact_user_id_idx" ON "Artifact"("user_id");

-- CreateIndex
CREATE INDEX "Artifact_campaign_id_idx" ON "Artifact"("campaign_id");

-- CreateIndex
CREATE INDEX "Artifact_gong_id_idx" ON "Artifact"("gong_id");

-- CreateIndex
CREATE INDEX "Artifact_broadcast_id_idx" ON "Artifact"("broadcast_id");

-- CreateIndex
CREATE UNIQUE INDEX "Artifact_user_id_slug_key" ON "Artifact"("user_id", "slug");

-- CreateIndex
CREATE INDEX "ArtifactEvent_artifact_id_created_at_idx" ON "ArtifactEvent"("artifact_id", "created_at");

-- CreateIndex
CREATE INDEX "ApiKey_user_id_idx" ON "ApiKey"("user_id");

-- CreateIndex
CREATE INDEX "ApiKey_key_prefix_idx" ON "ApiKey"("key_prefix");

-- CreateIndex
CREATE UNIQUE INDEX "Gong_publishable_key_key" ON "Gong"("publishable_key");

-- CreateIndex
CREATE INDEX "Gong_user_id_idx" ON "Gong"("user_id");

-- CreateIndex
CREATE INDEX "Gong_dedicated_sender_id_idx" ON "Gong"("dedicated_sender_id");

-- CreateIndex
CREATE INDEX "Gong_knowledge_base_id_idx" ON "Gong"("knowledge_base_id");

-- CreateIndex
CREATE UNIQUE INDEX "Gong_user_id_slug_key" ON "Gong"("user_id", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "NewsletterRecipient_unsubscribe_token_key" ON "NewsletterRecipient"("unsubscribe_token");

-- CreateIndex
CREATE UNIQUE INDEX "NewsletterRecipient_confirmation_token_key" ON "NewsletterRecipient"("confirmation_token");

-- CreateIndex
CREATE INDEX "NewsletterRecipient_user_id_idx" ON "NewsletterRecipient"("user_id");

-- CreateIndex
CREATE INDEX "NewsletterRecipient_gong_id_idx" ON "NewsletterRecipient"("gong_id");

-- CreateIndex
CREATE UNIQUE INDEX "NewsletterRecipient_user_id_email_key" ON "NewsletterRecipient"("user_id", "email");

-- CreateIndex
CREATE INDEX "GongSubscription_recipient_id_idx" ON "GongSubscription"("recipient_id");

-- CreateIndex
CREATE UNIQUE INDEX "GongSubscription_gong_id_recipient_id_key" ON "GongSubscription"("gong_id", "recipient_id");

-- CreateIndex
CREATE UNIQUE INDEX "CaptureSession_resume_token_key" ON "CaptureSession"("resume_token");

-- CreateIndex
CREATE INDEX "CaptureSession_status_last_touched_at_idx" ON "CaptureSession"("status", "last_touched_at");

-- CreateIndex
CREATE INDEX "CaptureSession_user_id_email_idx" ON "CaptureSession"("user_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "CaptureSession_gong_id_client_token_key" ON "CaptureSession"("gong_id", "client_token");

-- CreateIndex
CREATE INDEX "NewsletterBroadcast_user_id_idx" ON "NewsletterBroadcast"("user_id");

-- CreateIndex
CREATE INDEX "NewsletterBroadcast_gong_id_idx" ON "NewsletterBroadcast"("gong_id");

-- CreateIndex
CREATE INDEX "NewsletterBroadcast_knowledge_base_id_idx" ON "NewsletterBroadcast"("knowledge_base_id");

-- CreateIndex
CREATE INDEX "NewsletterBroadcast_status_scheduled_for_idx" ON "NewsletterBroadcast"("status", "scheduled_for");

-- CreateIndex
CREATE UNIQUE INDEX "NewsletterBroadcast_gong_id_slug_key" ON "NewsletterBroadcast"("gong_id", "slug");

-- CreateIndex
CREATE INDEX "GongMetricDaily_gong_id_idx" ON "GongMetricDaily"("gong_id");

-- CreateIndex
CREATE UNIQUE INDEX "GongMetricDaily_gong_id_metric_date_key" ON "GongMetricDaily"("gong_id", "metric_date");

-- CreateIndex
CREATE INDEX "NewsletterQueueItem_status_created_at_idx" ON "NewsletterQueueItem"("status", "created_at");

-- CreateIndex
CREATE INDEX "NewsletterQueueItem_broadcast_id_idx" ON "NewsletterQueueItem"("broadcast_id");

-- CreateIndex
CREATE INDEX "NewsletterQueueItem_user_id_idx" ON "NewsletterQueueItem"("user_id");

-- CreateIndex
CREATE INDEX "NewsletterQueueItem_idempotency_key_idx" ON "NewsletterQueueItem"("idempotency_key");

-- CreateIndex
CREATE INDEX "EventTriggerRule_user_id_event_name_idx" ON "EventTriggerRule"("user_id", "event_name");

-- CreateIndex
CREATE INDEX "BehavioralEvent_user_id_event_name_created_at_idx" ON "BehavioralEvent"("user_id", "event_name", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "BehavioralEvent_user_id_idempotency_key_key" ON "BehavioralEvent"("user_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "PendingEventDispatch_status_scheduled_at_idx" ON "PendingEventDispatch"("status", "scheduled_at");

-- CreateIndex
CREATE INDEX "ToolApproval_user_id_status_idx" ON "ToolApproval"("user_id", "status");

-- CreateIndex
CREATE INDEX "AgentJob_user_id_created_at_idx" ON "AgentJob"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

-- CreateIndex
CREATE INDEX "PushSubscription_user_id_idx" ON "PushSubscription"("user_id");

-- CreateIndex
CREATE INDEX "Notification_user_id_is_read_idx" ON "Notification"("user_id", "is_read");

-- CreateIndex
CREATE INDEX "Notification_user_id_created_at_idx" ON "Notification"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "WebhookSubscription_user_id_idx" ON "WebhookSubscription"("user_id");

-- CreateIndex
CREATE INDEX "WebhookDelivery_subscription_id_created_at_idx" ON "WebhookDelivery"("subscription_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "McpOAuthClient_client_id_key" ON "McpOAuthClient"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "McpOAuthAuthorizationCode_code_hash_key" ON "McpOAuthAuthorizationCode"("code_hash");

-- CreateIndex
CREATE INDEX "McpOAuthAuthorizationCode_user_id_idx" ON "McpOAuthAuthorizationCode"("user_id");

-- CreateIndex
CREATE INDEX "McpOAuthAuthorizationCode_expires_at_idx" ON "McpOAuthAuthorizationCode"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "McpOAuthConsentRequest_request_id_key" ON "McpOAuthConsentRequest"("request_id");

-- CreateIndex
CREATE INDEX "McpOAuthConsentRequest_user_id_idx" ON "McpOAuthConsentRequest"("user_id");

-- CreateIndex
CREATE INDEX "McpOAuthConsentRequest_expires_at_idx" ON "McpOAuthConsentRequest"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "McpOAuthGrant_access_token_hash_key" ON "McpOAuthGrant"("access_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "McpOAuthGrant_refresh_token_hash_key" ON "McpOAuthGrant"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "McpOAuthGrant_user_id_idx" ON "McpOAuthGrant"("user_id");

-- CreateIndex
CREATE INDEX "McpOAuthGrant_access_token_prefix_idx" ON "McpOAuthGrant"("access_token_prefix");

-- CreateIndex
CREATE UNIQUE INDEX "GitHubConnection_user_id_key" ON "GitHubConnection"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "ReferralProfile_user_id_key" ON "ReferralProfile"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "ReferralProfile_code_key" ON "ReferralProfile"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ReferralConversion_referred_user_id_key" ON "ReferralConversion"("referred_user_id");

-- CreateIndex
CREATE INDEX "ReferralConversion_referrer_user_id_idx" ON "ReferralConversion"("referrer_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerPayoutLedger_dodo_payment_id_key" ON "PartnerPayoutLedger"("dodo_payment_id");

-- CreateIndex
CREATE INDEX "PartnerPayoutLedger_referrer_user_id_idx" ON "PartnerPayoutLedger"("referrer_user_id");

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Domain" ADD CONSTRAINT "Domain_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DomainHealthSnapshot" ADD CONSTRAINT "DomainHealthSnapshot_domain_id_fkey" FOREIGN KEY ("domain_id") REFERENCES "Domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sender" ADD CONSTRAINT "Sender_domain_id_fkey" FOREIGN KEY ("domain_id") REFERENCES "Domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignSender" ADD CONSTRAINT "CampaignSender_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignSender" ADD CONSTRAINT "CampaignSender_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "Sender"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignMember" ADD CONSTRAINT "CampaignMember_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignMember" ADD CONSTRAINT "CampaignMember_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignInvite" ADD CONSTRAINT "CampaignInvite_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignInvite" ADD CONSTRAINT "CampaignInvite_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_knowledge_base_id_fkey" FOREIGN KEY ("knowledge_base_id") REFERENCES "KnowledgeBase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Blocklist" ADD CONSTRAINT "Blocklist_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UploadJob" ADD CONSTRAINT "UploadJob_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadActivityEvent" ADD CONSTRAINT "LeadActivityEvent_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Draft" ADD CONSTRAINT "Draft_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Draft" ADD CONSTRAINT "Draft_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Draft" ADD CONSTRAINT "Draft_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpStep" ADD CONSTRAINT "FollowUpStep_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpStep" ADD CONSTRAINT "FollowUpStep_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "Draft"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundEmail" ADD CONSTRAINT "OutboundEmail_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundEmail" ADD CONSTRAINT "OutboundEmail_domain_id_fkey" FOREIGN KEY ("domain_id") REFERENCES "Domain"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundEmail" ADD CONSTRAINT "OutboundEmail_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "Sender"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundEmail" ADD CONSTRAINT "OutboundEmail_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundEmail" ADD CONSTRAINT "OutboundEmail_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundEmail" ADD CONSTRAINT "OutboundEmail_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "Draft"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundEmail" ADD CONSTRAINT "OutboundEmail_reply_to_id_fkey" FOREIGN KEY ("reply_to_id") REFERENCES "OutboundEmail"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingEmail" ADD CONSTRAINT "PendingEmail_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingEmail" ADD CONSTRAINT "PendingEmail_domain_id_fkey" FOREIGN KEY ("domain_id") REFERENCES "Domain"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingEmail" ADD CONSTRAINT "PendingEmail_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingEmail" ADD CONSTRAINT "PendingEmail_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingEmail" ADD CONSTRAINT "PendingEmail_draft_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "Draft"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingEmail" ADD CONSTRAINT "PendingEmail_preferred_sender_id_fkey" FOREIGN KEY ("preferred_sender_id") REFERENCES "Sender"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSettings" ADD CONSTRAINT "UserSettings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserSettings" ADD CONSTRAINT "UserSettings_dedicated_newsletter_sender_id_fkey" FOREIGN KEY ("dedicated_newsletter_sender_id") REFERENCES "Sender"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeBase" ADD CONSTRAINT "KnowledgeBase_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeResource" ADD CONSTRAINT "KnowledgeResource_knowledge_base_id_fkey" FOREIGN KEY ("knowledge_base_id") REFERENCES "KnowledgeBase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeResource" ADD CONSTRAINT "KnowledgeResource_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Artifact" ADD CONSTRAINT "Artifact_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Artifact" ADD CONSTRAINT "Artifact_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Artifact" ADD CONSTRAINT "Artifact_gong_id_fkey" FOREIGN KEY ("gong_id") REFERENCES "Gong"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Artifact" ADD CONSTRAINT "Artifact_broadcast_id_fkey" FOREIGN KEY ("broadcast_id") REFERENCES "NewsletterBroadcast"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtifactEvent" ADD CONSTRAINT "ArtifactEvent_artifact_id_fkey" FOREIGN KEY ("artifact_id") REFERENCES "Artifact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Gong" ADD CONSTRAINT "Gong_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Gong" ADD CONSTRAINT "Gong_dedicated_sender_id_fkey" FOREIGN KEY ("dedicated_sender_id") REFERENCES "Sender"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Gong" ADD CONSTRAINT "Gong_knowledge_base_id_fkey" FOREIGN KEY ("knowledge_base_id") REFERENCES "KnowledgeBase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NewsletterRecipient" ADD CONSTRAINT "NewsletterRecipient_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NewsletterRecipient" ADD CONSTRAINT "NewsletterRecipient_gong_id_fkey" FOREIGN KEY ("gong_id") REFERENCES "Gong"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GongSubscription" ADD CONSTRAINT "GongSubscription_gong_id_fkey" FOREIGN KEY ("gong_id") REFERENCES "Gong"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GongSubscription" ADD CONSTRAINT "GongSubscription_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "NewsletterRecipient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptureSession" ADD CONSTRAINT "CaptureSession_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptureSession" ADD CONSTRAINT "CaptureSession_gong_id_fkey" FOREIGN KEY ("gong_id") REFERENCES "Gong"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NewsletterBroadcast" ADD CONSTRAINT "NewsletterBroadcast_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NewsletterBroadcast" ADD CONSTRAINT "NewsletterBroadcast_gong_id_fkey" FOREIGN KEY ("gong_id") REFERENCES "Gong"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NewsletterBroadcast" ADD CONSTRAINT "NewsletterBroadcast_knowledge_base_id_fkey" FOREIGN KEY ("knowledge_base_id") REFERENCES "KnowledgeBase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GongMetricDaily" ADD CONSTRAINT "GongMetricDaily_gong_id_fkey" FOREIGN KEY ("gong_id") REFERENCES "Gong"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NewsletterQueueItem" ADD CONSTRAINT "NewsletterQueueItem_broadcast_id_fkey" FOREIGN KEY ("broadcast_id") REFERENCES "NewsletterBroadcast"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NewsletterQueueItem" ADD CONSTRAINT "NewsletterQueueItem_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventTriggerRule" ADD CONSTRAINT "EventTriggerRule_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventTriggerRule" ADD CONSTRAINT "EventTriggerRule_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "Sender"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventTriggerRule" ADD CONSTRAINT "EventTriggerRule_target_campaign_id_fkey" FOREIGN KEY ("target_campaign_id") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventTriggerRule" ADD CONSTRAINT "EventTriggerRule_target_gong_id_fkey" FOREIGN KEY ("target_gong_id") REFERENCES "Gong"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BehavioralEvent" ADD CONSTRAINT "BehavioralEvent_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingEventDispatch" ADD CONSTRAINT "PendingEventDispatch_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "EventTriggerRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingEventDispatch" ADD CONSTRAINT "PendingEventDispatch_behavioral_event_id_fkey" FOREIGN KEY ("behavioral_event_id") REFERENCES "BehavioralEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolApproval" ADD CONSTRAINT "ToolApproval_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentJob" ADD CONSTRAINT "AgentJob_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookSubscription" ADD CONSTRAINT "WebhookSubscription_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookDelivery" ADD CONSTRAINT "WebhookDelivery_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "WebhookSubscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "McpOAuthAuthorizationCode" ADD CONSTRAINT "McpOAuthAuthorizationCode_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "McpOAuthConsentRequest" ADD CONSTRAINT "McpOAuthConsentRequest_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "McpOAuthGrant" ADD CONSTRAINT "McpOAuthGrant_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GitHubConnection" ADD CONSTRAINT "GitHubConnection_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferralProfile" ADD CONSTRAINT "ReferralProfile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerPayoutLedger" ADD CONSTRAINT "PartnerPayoutLedger_conversion_id_fkey" FOREIGN KEY ("conversion_id") REFERENCES "ReferralConversion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

