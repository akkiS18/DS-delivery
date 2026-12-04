-- DS Kuryer K2/K3 (docs/PLAN_COURIER_APP.md): courier runtime, online location, deliveries and offers.
-- Additive / constraint-widening only: existing taxi, self-delivery and pickup rows stay untouched.

-- Courier: online toggle and last known GPS point (only the last point, never a route history).
ALTER TABLE "Courier" ADD COLUMN "isOnline" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Courier" ADD COLUMN "onlineSince" TIMESTAMPTZ(3);
ALTER TABLE "Courier" ADD COLUMN "lastLat" DOUBLE PRECISION;
ALTER TABLE "Courier" ADD COLUMN "lastLng" DOUBLE PRECISION;
ALTER TABLE "Courier" ADD COLUMN "lastLocationAt" TIMESTAMPTZ(3);
ALTER TABLE "Courier" ADD CONSTRAINT "Courier_last_point_valid" CHECK (
  ("lastLat" IS NULL AND "lastLng" IS NULL)
  OR ("lastLat" IS NOT NULL AND "lastLng" IS NOT NULL AND "lastLat" BETWEEN -90 AND 90 AND "lastLng" BETWEEN -180 AND 180)
);
CREATE INDEX "Courier_isOnline_lastLocationAt_idx" ON "Courier"("isOnline", "lastLocationAt");

-- Order: frozen courier quote + delivery mode COURIER + delivered timestamp.
ALTER TABLE "Order" ADD COLUMN "courierFeeSom" INTEGER;
ALTER TABLE "Order" ADD COLUMN "courierDsShareSom" INTEGER;
ALTER TABLE "Order" ADD COLUMN "courierFromZoneId" TEXT;
ALTER TABLE "Order" ADD COLUMN "courierToZoneId" TEXT;
ALTER TABLE "Order" ADD COLUMN "courierDeliveredAt" TIMESTAMPTZ(3);

ALTER TABLE "Order" ADD CONSTRAINT "Order_courierFromZoneId_fkey" FOREIGN KEY ("courierFromZoneId") REFERENCES "DeliveryZone"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_courierToZoneId_fkey" FOREIGN KEY ("courierToZoneId") REFERENCES "DeliveryZone"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Order" DROP CONSTRAINT "Order_deliveryPreference_valid";
ALTER TABLE "Order" ADD CONSTRAINT "Order_deliveryPreference_valid" CHECK ("deliveryPreference" IN ('TAXI', 'WALK_OK', 'PICKUP', 'COURIER'));
ALTER TABLE "Order" DROP CONSTRAINT "Order_deliveryMode_valid";
ALTER TABLE "Order" ADD CONSTRAINT "Order_deliveryMode_valid" CHECK ("deliveryMode" IN ('TAXI', 'SELF', 'PICKUP', 'COURIER'));

ALTER TABLE "Order" ADD CONSTRAINT "Order_courier_fee_valid" CHECK (
  ("courierFeeSom" IS NULL AND "courierDsShareSom" IS NULL)
  OR ("courierFeeSom" IS NOT NULL AND "courierDsShareSom" IS NOT NULL AND "courierFeeSom" >= 0 AND "courierDsShareSom" BETWEEN 0 AND "courierFeeSom")
);
ALTER TABLE "Order" ADD CONSTRAINT "Order_courier_delivered_only_courier" CHECK ("courierDeliveredAt" IS NULL OR "deliveryMode" = 'COURIER');

-- A COURIER order never gets a TaxiDispatch while deliveryMode is COURIER (K3 explicitly flips it to TAXI only if taxiBackup falls back).
CREATE OR REPLACE FUNCTION "taxi_dispatch_not_for_self_delivery"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Order" WHERE "id" = NEW."orderId" AND "deliveryMode" IN ('SELF', 'PICKUP', 'COURIER')) THEN
    RAISE EXCEPTION 'taxi dispatch for a self-delivered, pickup or courier order' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- CustomerStrike: allow COURIER as a strike source when a customer does not receive a courier delivery.
ALTER TABLE "CustomerStrike" DROP CONSTRAINT "CustomerStrike_source_check";
ALTER TABLE "CustomerStrike" ADD CONSTRAINT "CustomerStrike_source_check" CHECK ("source" IN ('ADMIN', 'RESTAURANT', 'TAXI', 'COURIER'));

-- Active and completed DS courier deliveries. At most one open delivery per order.
CREATE TABLE "CourierDelivery" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "courierId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SEARCHING',
    "deliveryFeeSom" INTEGER NOT NULL,
    "dsShareSom" INTEGER NOT NULL,
    "foodCashSom" INTEGER NOT NULL DEFAULT 0,
    "feeCashSom" INTEGER NOT NULL DEFAULT 0,
    "roundNo" INTEGER NOT NULL DEFAULT 1,
    "searchStartedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "adminAlertedAt" TIMESTAMPTZ(3),
    "adminEscalatedAt" TIMESTAMPTZ(3),
    "assignedAt" TIMESTAMPTZ(3),
    "assignedLat" DOUBLE PRECISION,
    "assignedLng" DOUBLE PRECISION,
    "pickedUpAt" TIMESTAMPTZ(3),
    "pickedUpLat" DOUBLE PRECISION,
    "pickedUpLng" DOUBLE PRECISION,
    "arrivedAt" TIMESTAMPTZ(3),
    "arrivedLat" DOUBLE PRECISION,
    "arrivedLng" DOUBLE PRECISION,
    "deliveredAt" TIMESTAMPTZ(3),
    "deliveredLat" DOUBLE PRECISION,
    "deliveredLng" DOUBLE PRECISION,
    "deliveredDistanceM" INTEGER,
    "suspiciousDelivery" BOOLEAN NOT NULL DEFAULT false,
    "noShowAt" TIMESTAMPTZ(3),
    "noShowLat" DOUBLE PRECISION,
    "noShowLng" DOUBLE PRECISION,
    "noShowDistanceM" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "CourierDelivery_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CourierDelivery_status_valid" CHECK ("status" IN ('SEARCHING', 'OFFERED', 'ASSIGNED', 'PICKED_UP', 'DELIVERED', 'NO_SHOW', 'FALLBACK_TAXI', 'CANCELLED')),
    CONSTRAINT "CourierDelivery_fee_valid" CHECK ("deliveryFeeSom" >= 0 AND "dsShareSom" BETWEEN 0 AND "deliveryFeeSom"),
    CONSTRAINT "CourierDelivery_cash_valid" CHECK ("foodCashSom" >= 0 AND "feeCashSom" >= 0),
    CONSTRAINT "CourierDelivery_round_valid" CHECK ("roundNo" >= 1),
    CONSTRAINT "CourierDelivery_assigned_point_valid" CHECK (("assignedLat" IS NULL AND "assignedLng" IS NULL) OR ("assignedLat" IS NOT NULL AND "assignedLng" IS NOT NULL AND "assignedLat" BETWEEN -90 AND 90 AND "assignedLng" BETWEEN -180 AND 180)),
    CONSTRAINT "CourierDelivery_picked_up_point_valid" CHECK (("pickedUpLat" IS NULL AND "pickedUpLng" IS NULL) OR ("pickedUpLat" IS NOT NULL AND "pickedUpLng" IS NOT NULL AND "pickedUpLat" BETWEEN -90 AND 90 AND "pickedUpLng" BETWEEN -180 AND 180)),
    CONSTRAINT "CourierDelivery_arrived_point_valid" CHECK (("arrivedLat" IS NULL AND "arrivedLng" IS NULL) OR ("arrivedLat" IS NOT NULL AND "arrivedLng" IS NOT NULL AND "arrivedLat" BETWEEN -90 AND 90 AND "arrivedLng" BETWEEN -180 AND 180)),
    CONSTRAINT "CourierDelivery_delivered_point_valid" CHECK (("deliveredLat" IS NULL AND "deliveredLng" IS NULL) OR ("deliveredLat" IS NOT NULL AND "deliveredLng" IS NOT NULL AND "deliveredLat" BETWEEN -90 AND 90 AND "deliveredLng" BETWEEN -180 AND 180)),
    CONSTRAINT "CourierDelivery_no_show_point_valid" CHECK (("noShowLat" IS NULL AND "noShowLng" IS NULL) OR ("noShowLat" IS NOT NULL AND "noShowLng" IS NOT NULL AND "noShowLat" BETWEEN -90 AND 90 AND "noShowLng" BETWEEN -180 AND 180))
);
CREATE UNIQUE INDEX "CourierDelivery_one_open_per_order" ON "CourierDelivery"("orderId") WHERE "status" IN ('SEARCHING', 'OFFERED', 'ASSIGNED', 'PICKED_UP');
CREATE INDEX "CourierDelivery_courierId_status_idx" ON "CourierDelivery"("courierId", "status");
CREATE INDEX "CourierDelivery_status_updatedAt_idx" ON "CourierDelivery"("status", "updatedAt");
CREATE INDEX "CourierDelivery_orderId_idx" ON "CourierDelivery"("orderId");
ALTER TABLE "CourierDelivery" ADD CONSTRAINT "CourierDelivery_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourierDelivery" ADD CONSTRAINT "CourierDelivery_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Timed 40-second offers sent to individual online couriers. At most one PENDING offer per delivery at a time.
CREATE TABLE "CourierOffer" (
    "id" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "courierId" TEXT NOT NULL,
    "roundNo" INTEGER NOT NULL DEFAULT 1,
    "attemptNo" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "distanceM" INTEGER,
    "offeredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "respondedAt" TIMESTAMPTZ(3),
    CONSTRAINT "CourierOffer_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CourierOffer_status_valid" CHECK ("status" IN ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED')),
    CONSTRAINT "CourierOffer_numbers_valid" CHECK ("roundNo" >= 1 AND "attemptNo" >= 1)
);
CREATE UNIQUE INDEX "CourierOffer_one_pending_per_delivery" ON "CourierOffer"("deliveryId") WHERE "status" = 'PENDING';
CREATE INDEX "CourierOffer_courierId_status_expiresAt_idx" ON "CourierOffer"("courierId", "status", "expiresAt");
CREATE INDEX "CourierOffer_deliveryId_roundNo_attemptNo_idx" ON "CourierOffer"("deliveryId", "roundNo", "attemptNo");
ALTER TABLE "CourierOffer" ADD CONSTRAINT "CourierOffer_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "CourierDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourierOffer" ADD CONSTRAINT "CourierOffer_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE CASCADE ON UPDATE CASCADE;
