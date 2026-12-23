-- Delivery price by kilometres (owner 2026-12-23): what the customer pays the taxi driver, frozen when the order is placed. NULL = no price known
-- (older orders, the tariff switched off, no map point or no car road). Additive; never part of totalSom or of any payment.
ALTER TABLE "Order" ADD COLUMN "taxiFareSom" INTEGER;
ALTER TABLE "Order" ADD CONSTRAINT "Order_taxiFareSom_check" CHECK ("taxiFareSom" IS NULL OR "taxiFareSom" >= 0);
