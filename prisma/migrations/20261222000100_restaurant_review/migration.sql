-- Public restaurant reviews (owner 2026-12-22): any app user may rate a restaurant and write a text, with or without an order in the app.
-- One row per customer per restaurant. OrderRating (one per delivered order) stays as it is; additive, nothing is dropped.
CREATE TABLE "RestaurantReview" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "stars" INTEGER NOT NULL,
  "reasons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "note" TEXT,
  "fromOrderId" TEXT,
  "ratedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "hiddenAt" TIMESTAMPTZ(3),
  "hiddenBy" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RestaurantReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RestaurantReview_stars_range" CHECK ("stars" BETWEEN 1 AND 5)
);
CREATE UNIQUE INDEX "RestaurantReview_restaurantId_customerId_key" ON "RestaurantReview"("restaurantId", "customerId");
CREATE INDEX "RestaurantReview_restaurantId_ratedAt_idx" ON "RestaurantReview"("restaurantId", "ratedAt");
ALTER TABLE "RestaurantReview" ADD CONSTRAINT "RestaurantReview_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RestaurantReview" ADD CONSTRAINT "RestaurantReview_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing ratings of real orders become public stars (the newest one per customer). Their notes were promised to the restaurant only: not copied.
INSERT INTO "RestaurantReview" ("id", "restaurantId", "customerId", "stars", "fromOrderId", "ratedAt", "createdAt")
SELECT DISTINCT ON (r."restaurantId", r."customerId") 'rv_' || r."id", r."restaurantId", r."customerId", r."stars", r."orderId", r."createdAt", r."createdAt"
FROM "OrderRating" r JOIN "Order" o ON o."id" = r."orderId"
WHERE NOT o."paymentIsTest" AND NOT o."isDemo"
ORDER BY r."restaurantId", r."customerId", r."createdAt" DESC;
