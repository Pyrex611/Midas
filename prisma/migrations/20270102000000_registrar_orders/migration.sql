-- Vercel Domains Registrar purchase/order tracking (MIDAS-DOM-001)

CREATE TABLE IF NOT EXISTS "registrar_orders" (
  "id" TEXT NOT NULL,
  "user_id" UUID NOT NULL,
  "workspace_id" TEXT,
  "domain_name" TEXT NOT NULL,
  "years" INTEGER NOT NULL DEFAULT 1,
  "auto_renew" BOOLEAN NOT NULL DEFAULT true,
  "expected_price" DOUBLE PRECISION,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "vercel_order_id" TEXT,
  "idempotency_key" TEXT NOT NULL,
  "contact_encrypted" TEXT,
  "error_code" TEXT,
  "error_message" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "registrar_orders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "registrar_orders_vercel_order_id_key" ON "registrar_orders"("vercel_order_id");
CREATE UNIQUE INDEX IF NOT EXISTS "registrar_orders_user_id_idempotency_key_key" ON "registrar_orders"("user_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "registrar_orders_user_id_created_at_idx" ON "registrar_orders"("user_id", "created_at");
