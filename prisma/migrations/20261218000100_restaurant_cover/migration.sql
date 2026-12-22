-- Owner request 2026-12-18: an optional dedicated menu-header cover next to RestaurantImage and RestaurantLogo.
-- Additive: a new table, no existing row changes. When present, ?slot=cover serves RestaurantCover, while
-- RestaurantImage keeps the wide hero/home card picture and RestaurantLogo serves 1:1 square/circle frames.
CREATE TABLE "RestaurantCover" (
 "restaurantId" TEXT NOT NULL,
 "mime" TEXT NOT NULL,
 "data" BYTEA NOT NULL,
 "sha256" TEXT NOT NULL,
 "version" INTEGER NOT NULL DEFAULT 1,
 "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "RestaurantCover_pkey" PRIMARY KEY ("restaurantId"),
 CONSTRAINT "RestaurantCover_mime_valid" CHECK ("mime" IN ('image/jpeg','image/png','image/webp')),
 CONSTRAINT "RestaurantCover_size" CHECK (octet_length("data") BETWEEN 1024 AND 3145728)
);
ALTER TABLE "RestaurantCover" ADD CONSTRAINT "RestaurantCover_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
