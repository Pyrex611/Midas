CREATE TABLE IF NOT EXISTS "system_logs" (
  "id" TEXT NOT NULL,
  "level" TEXT NOT NULL DEFAULT 'error',
  "source" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "path" TEXT,
  "method" TEXT,
  "status_code" INTEGER,
  "request_id" TEXT,
  "user_id" TEXT,
  "context" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "system_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "system_logs_created_at_idx" ON "system_logs"("created_at");
CREATE INDEX IF NOT EXISTS "system_logs_level_created_at_idx" ON "system_logs"("level", "created_at");
CREATE INDEX IF NOT EXISTS "system_logs_request_id_idx" ON "system_logs"("request_id");
