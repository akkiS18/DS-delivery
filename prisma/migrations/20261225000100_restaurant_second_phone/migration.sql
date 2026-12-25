-- Owner request 2026-12-25: a restaurant may have two phones. The second one is only for the administrator (DS Admin); customers, taxi and couriers keep
-- getting "pickupPhone". Additive and nullable: NULL = one phone, as before.
ALTER TABLE "Restaurant" ADD COLUMN "pickupPhone2" TEXT;
