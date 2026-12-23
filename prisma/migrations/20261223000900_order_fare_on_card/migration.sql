-- Owner decision 2026-12-23: a customer who pays by card pays the way together with the food, onto the platform's card; DS then pays the driver.
-- "fareOnCardSom" = the part of the card payment that is the price of the way, frozen when the order is placed. NULL = the way is not on the card
-- (cash, on foot, a restaurant with cards of its own, an older app, every order before this change). Additive; never part of totalSom.
ALTER TABLE "Order" ADD COLUMN "fareOnCardSom" INTEGER;
ALTER TABLE "Order" ADD CONSTRAINT "Order_fareOnCardSom_check" CHECK ("fareOnCardSom" IS NULL OR "fareOnCardSom" >= 0);

-- What DS owes a taxi is now also written for an order that never had a DS courier delivery.
ALTER TABLE "CourierTaxiFallback" ALTER COLUMN "deliveryId" DROP NOT NULL;
