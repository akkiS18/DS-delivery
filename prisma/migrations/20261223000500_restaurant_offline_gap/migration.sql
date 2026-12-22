-- Missed orders report: a stretch of time when no phone of the restaurant spoke to the server (written when one speaks again).
CREATE TABLE "RestaurantOfflineGap" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "fromAt" TIMESTAMPTZ(3) NOT NULL,
  "toAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "RestaurantOfflineGap_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RestaurantOfflineGap_order_check" CHECK ("toAt" > "fromAt")
);
-- Two phones coming back at the same moment write one gap.
CREATE UNIQUE INDEX "RestaurantOfflineGap_restaurantId_fromAt_key" ON "RestaurantOfflineGap"("restaurantId", "fromAt");
ALTER TABLE "RestaurantOfflineGap" ADD CONSTRAINT "RestaurantOfflineGap_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
