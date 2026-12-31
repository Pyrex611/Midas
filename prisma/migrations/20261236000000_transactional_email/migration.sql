-- Additive transactional & operational email schema (MIDAS-TXN-001)

ALTER TABLE "Domain" ADD COLUMN IF NOT EXISTS "brevo_api_key_encrypted" TEXT;
ALTER TABLE "Domain" ADD COLUMN IF NOT EXISTS "brevo_webhook_token_encrypted" TEXT;
ALTER TABLE "Domain" ADD COLUMN IF NOT EXISTS "brevo_sender_email" TEXT;
ALTER TABLE "Domain" ADD COLUMN IF NOT EXISTS "brevo_sender_id" TEXT;
ALTER TABLE "Domain" ADD COLUMN IF NOT EXISTS "brevo_verified_at" TIMESTAMP(3);
ALTER TABLE "ApiKey" ADD COLUMN IF NOT EXISTS "project_id" TEXT;

CREATE TABLE IF NOT EXISTS "workspaces" (
  "id" TEXT NOT NULL,
  "owner_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "workspaces_owner_id_key" ON "workspaces"("owner_id");

CREATE TABLE IF NOT EXISTS "projects" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "default_from_email" TEXT,
  "default_from_name" TEXT,
  "allowed_from_domains" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "projects_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "projects_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "projects_workspace_id_slug_key" ON "projects"("workspace_id", "slug");

CREATE TABLE IF NOT EXISTS "transactional_templates" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "category" TEXT NOT NULL DEFAULT 'operational',
  "subject" TEXT NOT NULL,
  "html_body" TEXT NOT NULL,
  "text_body" TEXT,
  "layout" TEXT NOT NULL DEFAULT 'inherit',
  "from_name" TEXT,
  "reply_to" TEXT,
  "variables_json" JSONB,
  "version" INTEGER NOT NULL DEFAULT 1,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_by" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "transactional_templates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "transactional_templates_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "transactional_templates_project_id_slug_key" ON "transactional_templates"("project_id", "slug");
CREATE INDEX IF NOT EXISTS "transactional_templates_workspace_id_idx" ON "transactional_templates"("workspace_id");

CREATE TABLE IF NOT EXISTS "transactional_template_versions" (
  "id" TEXT NOT NULL,
  "template_id" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "subject" TEXT NOT NULL,
  "html_body" TEXT NOT NULL,
  "text_body" TEXT,
  "layout" TEXT NOT NULL,
  "from_name" TEXT,
  "reply_to" TEXT,
  "variables_json" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "transactional_template_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "transactional_template_versions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "transactional_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "transactional_template_versions_template_id_version_key" ON "transactional_template_versions"("template_id", "version");

CREATE TABLE IF NOT EXISTS "transactional_messages" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "api_key_id" TEXT,
  "template_slug" TEXT,
  "template_version" INTEGER,
  "category" TEXT NOT NULL DEFAULT 'operational',
  "to_emails" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "cc_emails" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "bcc_emails" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "subject" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "provider" TEXT,
  "provider_message_id" TEXT,
  "idempotency_key" TEXT,
  "correlation_id" TEXT,
  "metadata" JSONB,
  "rendered_html" TEXT,
  "rendered_text" TEXT,
  "last_error" TEXT,
  "last_error_code" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sent_at" TIMESTAMP(3),
  "delivered_at" TIMESTAMP(3),
  "failed_at" TIMESTAMP(3),
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "transactional_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "transactional_messages_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "transactional_messages_project_id_idempotency_key_key" ON "transactional_messages"("project_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "transactional_messages_workspace_id_created_at_idx" ON "transactional_messages"("workspace_id", "created_at");
CREATE INDEX IF NOT EXISTS "transactional_messages_status_created_at_idx" ON "transactional_messages"("status", "created_at");
CREATE INDEX IF NOT EXISTS "transactional_messages_correlation_id_idx" ON "transactional_messages"("correlation_id");
CREATE INDEX IF NOT EXISTS "transactional_messages_provider_message_id_idx" ON "transactional_messages"("provider_message_id");

CREATE TABLE IF NOT EXISTS "recipient_groups" (
  "id" TEXT NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "emails" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "recipient_groups_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "recipient_groups_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "recipient_groups_project_id_slug_key" ON "recipient_groups"("project_id", "slug");
