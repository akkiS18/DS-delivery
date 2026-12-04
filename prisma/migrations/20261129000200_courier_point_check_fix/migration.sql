-- DS Kuryer K0 fix: "Restaurant_pickup_point_valid" let a half point through (lat set, lng NULL), because "NULL BETWEEN ..." is NULL and a
-- CHECK passes on NULL. Same rule, now with explicit NOT NULLs. The table has no half points (the service always writes both or neither),
-- so the constraint is replaced as a whole; it fails only if someone wrote a half point by hand in between.
ALTER TABLE "Restaurant" DROP CONSTRAINT "Restaurant_pickup_point_valid";
ALTER TABLE "Restaurant" ADD CONSTRAINT "Restaurant_pickup_point_valid" CHECK (
  ("pickupLat" IS NULL AND "pickupLng" IS NULL)
  OR ("pickupLat" IS NOT NULL AND "pickupLng" IS NOT NULL
      AND "pickupLat" BETWEEN -90 AND 90 AND "pickupLng" BETWEEN -180 AND 180)
);
