-- Hand-over code (owner decision 2026-12-22): the restaurant tells it to the courier, the courier types it when taking the food. NULL = assigned before this existed.
ALTER TABLE "CourierDelivery" ADD COLUMN "handoverCode" TEXT;
ALTER TABLE "CourierDelivery" ADD CONSTRAINT "CourierDelivery_handoverCode_check" CHECK ("handoverCode" IS NULL OR "handoverCode" ~ '^[0-9]{3}$');
