-- Human approval records for sends requested by outside agents (idempotent)
CREATE TABLE IF NOT EXISTS "ToolApproval" (
  "id"         TEXT PRIMARY KEY,
  "user_id"    UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "tool_name"  TEXT NOT NULL,
  "args_hash"  TEXT NOT NULL,
  "summary"    TEXT NOT NULL,
  "status"     TEXT NOT NULL DEFAULT 'PENDING',
  "expires_at" TIMESTAMP(3) NOT NULL,
  "decided_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "ToolApproval_user_id_status_idx" ON "ToolApproval"("user_id", "status");
ALTER TABLE "ToolApproval" ENABLE ROW LEVEL SECURITY;
