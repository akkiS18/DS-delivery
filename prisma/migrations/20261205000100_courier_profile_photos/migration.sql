ALTER TABLE "Courier"
  ADD COLUMN "vehicleModel" TEXT,
  ADD COLUMN "vehicleColor" TEXT,
  ADD COLUMN "vehiclePlate" TEXT;

CREATE TABLE "CourierPhoto" (
  "courierId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "mime" TEXT NOT NULL,
  "data" BYTEA NOT NULL,
  "sha256" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourierPhoto_pkey" PRIMARY KEY ("courierId", "kind"),
  CONSTRAINT "CourierPhoto_kind_check" CHECK ("kind" IN ('DRIVER', 'VEHICLE')),
  CONSTRAINT "CourierPhoto_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
