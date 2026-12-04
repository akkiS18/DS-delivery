-- DS Kuryer K0 (owner decisions 2026-11-29, docs/PLAN_COURIER_APP.md): the server foundation for DS's own couriers.
-- Additive only: two nullable columns on "Restaurant" and four new tables. No existing row is rewritten, nothing is dropped, and no customer,
-- restaurant or taxi flow reads any of it yet (courier mode stays OFF: PlatformSetting courier_mode_enabled is absent = false).

-- The restaurant's pickup point on the map (set by the administrator). Both or neither, inside valid coordinates.
ALTER TABLE "Restaurant" ADD COLUMN "pickupLat" DOUBLE PRECISION;
ALTER TABLE "Restaurant" ADD COLUMN "pickupLng" DOUBLE PRECISION;
ALTER TABLE "Restaurant" ADD CONSTRAINT "Restaurant_pickup_point_valid" CHECK (
  ("pickupLat" IS NULL AND "pickupLng" IS NULL)
  OR ("pickupLat" BETWEEN -90 AND 90 AND "pickupLng" BETWEEN -180 AND 180)
);

CREATE TABLE "Courier" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "transport" TEXT NOT NULL,
    "cashLimitSom" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "passwordHash" TEXT NOT NULL,
    "passwordVersion" INTEGER NOT NULL DEFAULT 1,
    "passwordChangedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "Courier_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Courier_phone_format" CHECK ("phone" ~ '^\+998[0-9]{9}$'),
    CONSTRAINT "Courier_transport_valid" CHECK ("transport" IN ('FOOT', 'BIKE', 'MOTO', 'CAR')),
    CONSTRAINT "Courier_cash_limit_valid" CHECK ("cashLimitSom" IS NULL OR "cashLimitSom" BETWEEN 0 AND 10000000),
    CONSTRAINT "Courier_name_valid" CHECK (char_length("name") BETWEEN 2 AND 80)
);
CREATE UNIQUE INDEX "Courier_phone_key" ON "Courier"("phone");
CREATE INDEX "Courier_isActive_idx" ON "Courier"("isActive");

CREATE TABLE "CourierSession" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "courierId" TEXT NOT NULL,
    "passwordVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(3),
    CONSTRAINT "CourierSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CourierSession_tokenHash_key" ON "CourierSession"("tokenHash");
CREATE INDEX "CourierSession_courierId_revokedAt_expiresAt_idx" ON "CourierSession"("courierId", "revokedAt", "expiresAt");
ALTER TABLE "CourierSession" ADD CONSTRAINT "CourierSession_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A zone polygon is a JSON array of [lat, lng] pairs; its shape (3..300 points, no self-crossing) is checked by the service, the DB only
-- refuses something that is not an array.
CREATE TABLE "DeliveryZone" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "polygon" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "DeliveryZone_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DeliveryZone_polygon_is_array" CHECK (jsonb_typeof("polygon") = 'array' AND jsonb_array_length("polygon") BETWEEN 3 AND 300),
    CONSTRAINT "DeliveryZone_name_valid" CHECK (char_length("name") BETWEEN 1 AND 60)
);
CREATE UNIQUE INDEX "DeliveryZone_name_key" ON "DeliveryZone"("name");

-- Zone-to-zone courier price (so'm). One row per ordered pair (primary key); a missing pair means no courier price.
CREATE TABLE "ZonePrice" (
    "fromZoneId" TEXT NOT NULL,
    "toZoneId" TEXT NOT NULL,
    "priceSom" INTEGER NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ZonePrice_pkey" PRIMARY KEY ("fromZoneId","toZoneId"),
    CONSTRAINT "ZonePrice_price_valid" CHECK ("priceSom" BETWEEN 1000 AND 1000000)
);
CREATE INDEX "ZonePrice_toZoneId_idx" ON "ZonePrice"("toZoneId");
ALTER TABLE "ZonePrice" ADD CONSTRAINT "ZonePrice_fromZoneId_fkey" FOREIGN KEY ("fromZoneId") REFERENCES "DeliveryZone"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ZonePrice" ADD CONSTRAINT "ZonePrice_toZoneId_fkey" FOREIGN KEY ("toZoneId") REFERENCES "DeliveryZone"("id") ON DELETE CASCADE ON UPDATE CASCADE;
