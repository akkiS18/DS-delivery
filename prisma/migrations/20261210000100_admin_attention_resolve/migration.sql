-- Admin app "Diqqat": "Hal qilindi" (additive: one nullable column, no data change).
ALTER TABLE "AdminAttentionAck" ADD COLUMN "resolvedAt" TIMESTAMPTZ(3);
