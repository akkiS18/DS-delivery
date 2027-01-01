-- DS Admin "Yangi buyurtma" (owner 2026-12-16 plan D, 2027-01-01): an administrator puts an order together for a customer who phoned.
-- Additive: nullable / defaulted columns and one new table; nothing existing is read or written differently.
ALTER TABLE "Order" ADD COLUMN "createdByAdminTelegramId" TEXT;
CREATE INDEX "Order_admin_made_idx" ON "Order"("createdAt") WHERE "createdByAdminTelegramId" IS NOT NULL;

-- A line the administrator wrote by hand (not on the menu, "productId" is NULL).
ALTER TABLE "OrderItem" ADD COLUMN "custom" BOOLEAN NOT NULL DEFAULT false;

-- A cash order waits here until the customer agrees: before that there is no order and the restaurant sees nothing. "input" is what the order will be made
-- from (all prices are read again then), "lines" and the sums are what the customer is shown and agrees to.
CREATE TABLE "PreparedOrder" (
  "id" TEXT NOT NULL,
  "checkoutKey" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "createdBy" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'WAITING',
  "input" JSONB NOT NULL,
  "lines" JSONB NOT NULL,
  "totalSom" INTEGER NOT NULL,
  "deliveryFeeSom" INTEGER,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "answeredAt" TIMESTAMPTZ(3),
  "orderId" TEXT,
  CONSTRAINT "PreparedOrder_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PreparedOrder_status_check" CHECK ("status" IN ('WAITING', 'CONFIRMED', 'DECLINED', 'CANCELLED')),
  CONSTRAINT "PreparedOrder_order_check" CHECK ("orderId" IS NULL OR "status" = 'CONFIRMED')
);
CREATE UNIQUE INDEX "PreparedOrder_checkoutKey_key" ON "PreparedOrder"("checkoutKey");
CREATE UNIQUE INDEX "PreparedOrder_orderId_key" ON "PreparedOrder"("orderId");
CREATE INDEX "PreparedOrder_customerId_status_idx" ON "PreparedOrder"("customerId", "status");
CREATE INDEX "PreparedOrder_status_expiresAt_idx" ON "PreparedOrder"("status", "expiresAt");
ALTER TABLE "PreparedOrder" ADD CONSTRAINT "PreparedOrder_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PreparedOrder" ADD CONSTRAINT "PreparedOrder_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PreparedOrder" ADD CONSTRAINT "PreparedOrder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
