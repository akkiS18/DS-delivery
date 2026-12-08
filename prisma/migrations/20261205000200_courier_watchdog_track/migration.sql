-- DS Kuryer K8 (docs/PLAN_COURIER_APP.md): courier rule breaking (silent / late / lost courier, strikes and blocks, mock GPS),
-- the customer's "Yo'q, olmadim", and route statistics (GPS points recorded only during an active delivery).
-- Additive only: new nullable columns, new tables, and two CHECK constraints widened with one more allowed value.

-- 1. Courier: block, the reason the system switched duty off, last mock-location sighting.
ALTER TABLE "Courier"
  ADD COLUMN "blockedUntil" TIMESTAMPTZ(3),
  ADD COLUMN "dutyOffReason" TEXT,
  ADD COLUMN "mockSeenAt" TIMESTAMPTZ(3);

ALTER TABLE "Courier" ADD CONSTRAINT "Courier_dutyOffReason_valid"
  CHECK ("dutyOffReason" IS NULL OR "dutyOffReason" IN ('MISSED_OFFERS', 'SILENT', 'BLOCKED'));

-- 2. CourierDelivery: the LOST status, watchdog alert stamps, customer dispute, transport snapshot and route summary.
ALTER TABLE "CourierDelivery" DROP CONSTRAINT "CourierDelivery_status_valid";
ALTER TABLE "CourierDelivery" ADD CONSTRAINT "CourierDelivery_status_valid"
  CHECK ("status" IN ('SEARCHING', 'OFFERED', 'ASSIGNED', 'PICKED_UP', 'DELIVERED', 'NO_SHOW', 'FALLBACK_TAXI', 'CANCELLED', 'LOST'));

ALTER TABLE "CourierDelivery"
  ADD COLUMN "silentAlertedAt" TIMESTAMPTZ(3),
  ADD COLUMN "silentEscalatedAt" TIMESTAMPTZ(3),
  ADD COLUMN "pickupLateAlertedAt" TIMESTAMPTZ(3),
  ADD COLUMN "deliveryLateAlertedAt" TIMESTAMPTZ(3),
  ADD COLUMN "lostAt" TIMESTAMPTZ(3),
  ADD COLUMN "lostBy" TEXT,
  ADD COLUMN "lostNote" TEXT,
  ADD COLUMN "lostDebtSom" INTEGER,
  ADD COLUMN "mockDetected" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "customerDisputeAt" TIMESTAMPTZ(3),
  ADD COLUMN "transport" TEXT,
  ADD COLUMN "statsComputedAt" TIMESTAMPTZ(3),
  ADD COLUMN "toRestaurantDistanceM" INTEGER,
  ADD COLUMN "toCustomerDistanceM" INTEGER,
  ADD COLUMN "toRestaurantSec" INTEGER,
  ADD COLUMN "toCustomerSec" INTEGER,
  ADD COLUMN "avgSpeedKmh" DOUBLE PRECISION,
  ADD COLUMN "maxSpeedKmh" DOUBLE PRECISION,
  ADD COLUMN "maxGapSec" INTEGER,
  ADD COLUMN "trackPoints" INTEGER,
  ADD COLUMN "mockPoints" INTEGER,
  ADD COLUMN "toRestaurantRoute" TEXT,
  ADD COLUMN "toCustomerRoute" TEXT;

ALTER TABLE "CourierDelivery" ADD CONSTRAINT "CourierDelivery_lost_debt_valid" CHECK ("lostDebtSom" IS NULL OR "lostDebtSom" >= 0);
ALTER TABLE "CourierDelivery" ADD CONSTRAINT "CourierDelivery_stats_nonneg" CHECK (
  ("toRestaurantDistanceM" IS NULL OR "toRestaurantDistanceM" >= 0) AND ("toCustomerDistanceM" IS NULL OR "toCustomerDistanceM" >= 0) AND
  ("toRestaurantSec" IS NULL OR "toRestaurantSec" >= 0) AND ("toCustomerSec" IS NULL OR "toCustomerSec" >= 0) AND
  ("trackPoints" IS NULL OR "trackPoints" >= 0) AND ("mockPoints" IS NULL OR "mockPoints" >= 0) AND ("maxGapSec" IS NULL OR "maxGapSec" >= 0)
);

-- The statistics worker looks for closed deliveries whose summary is not computed yet.
CREATE INDEX "CourierDelivery_stats_pending_idx" ON "CourierDelivery" ("updatedAt")
  WHERE "statsComputedAt" IS NULL AND "status" IN ('DELIVERED', 'NO_SHOW', 'LOST');

-- 3. Ledger: a lost order's food cost owed by the courier.
ALTER TABLE "CourierLedgerEntry" DROP CONSTRAINT "CourierLedgerEntry_kind_valid";
ALTER TABLE "CourierLedgerEntry" ADD CONSTRAINT "CourierLedgerEntry_kind_valid"
  CHECK ("kind" IN ('DELIVERY_CARD', 'DELIVERY_CASH', 'DELIVERY_NO_SHOW', 'CASH_HANDOVER', 'PAYOUT', 'LOST_ORDER'));

-- 4. Courier strikes (rule breaking). Never deleted: a mistaken strike is revoked.
CREATE TABLE "CourierStrike" (
  "id" TEXT NOT NULL,
  "courierId" TEXT NOT NULL,
  "deliveryId" TEXT,
  "kind" TEXT NOT NULL,
  "note" TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMPTZ(3),
  "revokedBy" TEXT,
  CONSTRAINT "CourierStrike_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CourierStrike_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CourierStrike_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "CourierDelivery"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CourierStrike_kind_valid" CHECK ("kind" IN ('SILENT_ABANDON', 'LOST_WITH_ORDER', 'LATE', 'SUSPICIOUS_DELIVERY', 'CUSTOMER_COMPLAINT', 'MOCK_GPS', 'OTHER')),
  CONSTRAINT "CourierStrike_revoke_pair" CHECK (("revokedAt" IS NULL) = ("revokedBy" IS NULL))
);
-- One strike of a kind per courier per delivery (a retried watchdog cycle or a double tap adds nothing).
CREATE UNIQUE INDEX "CourierStrike_one_per_delivery_kind" ON "CourierStrike" ("courierId", "deliveryId", "kind") WHERE "deliveryId" IS NOT NULL;
CREATE INDEX "CourierStrike_courierId_createdAt_idx" ON "CourierStrike" ("courierId", "createdAt");

-- 5. Raw GPS points of a delivery (kept 30 days, then deleted by the worker; the summary on CourierDelivery stays).
CREATE TABLE "CourierTrackPoint" (
  "id" BIGSERIAL NOT NULL,
  "courierId" TEXT NOT NULL,
  "lat" DOUBLE PRECISION NOT NULL,
  "lng" DOUBLE PRECISION NOT NULL,
  "accuracyM" REAL,
  "speedMps" REAL,
  "heading" REAL,
  "mock" BOOLEAN NOT NULL DEFAULT false,
  "recordedAt" TIMESTAMPTZ(3) NOT NULL,
  "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourierTrackPoint_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CourierTrackPoint_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CourierTrackPoint_point_valid" CHECK ("lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180),
  CONSTRAINT "CourierTrackPoint_numbers_valid" CHECK (("accuracyM" IS NULL OR "accuracyM" >= 0) AND ("speedMps" IS NULL OR "speedMps" >= 0))
);
-- A re-sent batch (phone retry after a timeout) inserts nothing twice.
CREATE UNIQUE INDEX "CourierTrackPoint_courierId_recordedAt_key" ON "CourierTrackPoint" ("courierId", "recordedAt");
CREATE INDEX "CourierTrackPoint_recordedAt_idx" ON "CourierTrackPoint" ("recordedAt");

-- 6. Order: the customer's "Yo'q, olmadim" (once).
ALTER TABLE "Order" ADD COLUMN "customerNotReceivedAt" TIMESTAMPTZ(3);
