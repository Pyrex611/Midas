-- When the receiving server accepted the message (shown as delivered ticks in the inbox)
ALTER TABLE "OutboundEmail" ADD COLUMN IF NOT EXISTS "delivered_at" TIMESTAMP(3);
