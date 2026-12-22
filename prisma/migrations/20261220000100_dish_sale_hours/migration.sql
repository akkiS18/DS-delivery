-- Per-dish sale hours (docs/PLAN_DISH_SCHEDULE.md). Additive: every existing dish keeps NULLs, i.e. stays on sale exactly as before.
ALTER TABLE "Product" ADD COLUMN "saleHours" JSONB;
ALTER TABLE "Product" ADD COLUMN "saleOverride" TEXT;
ALTER TABLE "Product" ADD COLUMN "saleOverrideUntil" TIMESTAMPTZ(3);

-- A temporary decision always has an end.
ALTER TABLE "Product" ADD CONSTRAINT "Product_sale_override_valid" CHECK (
  ("saleOverride" IS NULL AND "saleOverrideUntil" IS NULL)
  OR ("saleOverride" IS NOT NULL AND "saleOverride" IN ('ON', 'OFF') AND "saleOverrideUntil" IS NOT NULL)
);
-- The server adds packaging to a dish by itself; packaging that is off sale by the clock would silently not be charged.
ALTER TABLE "Product" ADD CONSTRAINT "Product_packaging_no_sale_hours" CHECK (
  NOT "isPackaging" OR ("saleHours" IS NULL AND "saleOverride" IS NULL)
);
