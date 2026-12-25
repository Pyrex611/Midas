-- Artifacts v1: file metadata, adaptive mode scaffolding, and smart-link click events.
ALTER TABLE "Artifact" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'LINK';
ALTER TABLE "Artifact" ADD COLUMN IF NOT EXISTS "storage_path" TEXT;
ALTER TABLE "Artifact" ADD COLUMN IF NOT EXISTS "mode" TEXT NOT NULL DEFAULT 'STATIC';
ALTER TABLE "Artifact" ADD COLUMN IF NOT EXISTS "template_body" TEXT;
ALTER TABLE "Artifact" ADD COLUMN IF NOT EXISTS "defaults" JSONB;
ALTER TABLE "Artifact" ADD COLUMN IF NOT EXISTS "format" TEXT NOT NULL DEFAULT 'WEB';
ALTER TABLE "Artifact" ADD COLUMN IF NOT EXISTS "scan_status" TEXT NOT NULL DEFAULT 'CLEAN';
ALTER TABLE "Artifact" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS "ArtifactEvent" (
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

CREATE INDEX IF NOT EXISTS "ArtifactEvent_artifact_id_created_at_idx"
  ON "ArtifactEvent"("artifact_id", "created_at");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ArtifactEvent_artifact_id_fkey'
  ) THEN
    ALTER TABLE "ArtifactEvent"
      ADD CONSTRAINT "ArtifactEvent_artifact_id_fkey"
      FOREIGN KEY ("artifact_id") REFERENCES "Artifact"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
