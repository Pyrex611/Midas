-- Background jobs for long-running chat commands (idempotent)
CREATE TABLE IF NOT EXISTS "AgentJob" (
  "id"         TEXT PRIMARY KEY,
  "user_id"    UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "status"     TEXT NOT NULL DEFAULT 'QUEUED',
  "input"      JSONB NOT NULL,
  "result"     JSONB,
  "error"      TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "AgentJob_user_id_created_at_idx" ON "AgentJob"("user_id", "created_at");
ALTER TABLE "AgentJob" ENABLE ROW LEVEL SECURITY;
