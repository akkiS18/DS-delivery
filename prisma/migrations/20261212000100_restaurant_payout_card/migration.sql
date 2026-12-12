-- Owner request 2026-12-12: the card an administrator transfers a restaurant's money to, kept next to the payout so it can be copied with one tap.
-- Additive: a new table, no existing row changes. It is NOT a card customers pay to ("Card"): it is never offered at checkout or matched.
CREATE TABLE "RestaurantPayoutCard" (
 "restaurantId" TEXT NOT NULL,
 "number" TEXT NOT NULL,
 "setBy" TEXT NOT NULL,
 "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "RestaurantPayoutCard_pkey" PRIMARY KEY ("restaurantId"),
 CONSTRAINT "RestaurantPayoutCard_number_format" CHECK ("number" ~ '^[0-9]{16}$')
);
ALTER TABLE "RestaurantPayoutCard" ADD CONSTRAINT "RestaurantPayoutCard_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
