-- Owner request 2026-12-28: a customer who orders again from the same restaurant to the same place, while the first cash order has not been handed to the
-- courier, gets the dishes added to that order instead of a second order. One row per such checkout. "checkoutKey" is the key of the second checkout: a
-- repeated tap finds this row and adds nothing twice. "acknowledgedAt" = the kitchen pressed "Qabul qildim" after the dishes were added.
-- Additive: nothing is written here until PlatformSetting order_add_to_open is "true" (it is off by default).
CREATE TABLE "OrderAddition" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "checkoutKey" TEXT NOT NULL,
  "addedSom" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "acknowledgedAt" TIMESTAMPTZ(3),
  CONSTRAINT "OrderAddition_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OrderAddition_addedSom_check" CHECK ("addedSom" >= 0)
);
CREATE UNIQUE INDEX "OrderAddition_checkoutKey_key" ON "OrderAddition"("checkoutKey");
CREATE INDEX "OrderAddition_orderId_createdAt_idx" ON "OrderAddition"("orderId", "createdAt");
ALTER TABLE "OrderAddition" ADD CONSTRAINT "OrderAddition_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Which addition brought the line; NULL = it was there from the start (every line before this change).
ALTER TABLE "OrderItem" ADD COLUMN "additionId" TEXT;
CREATE INDEX "OrderItem_additionId_idx" ON "OrderItem"("additionId");
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_additionId_fkey" FOREIGN KEY ("additionId") REFERENCES "OrderAddition"("id") ON DELETE SET NULL ON UPDATE CASCADE;
