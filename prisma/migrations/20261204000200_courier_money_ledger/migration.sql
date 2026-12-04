-- DS Kuryer K5 (docs/PLAN_COURIER_APP.md): append-only courier ledger (earnings, cash food held, DS share debt,
-- cash handovers, daily payouts) and DS-paid taxi fallback expense tracking.

CREATE TABLE "CourierLedgerEntry" (
  "id" TEXT NOT NULL,
  "courierId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "deliveryId" TEXT,
  "orderId" TEXT,
  "cardEarningDeltaSom" INTEGER NOT NULL DEFAULT 0,
  "cashFoodDeltaSom" INTEGER NOT NULL DEFAULT 0,
  "dsShareDebtDeltaSom" INTEGER NOT NULL DEFAULT 0,
  "actorId" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "CourierLedgerEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CourierLedgerEntry_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CourierLedgerEntry_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "CourierDelivery"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CourierLedgerEntry_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CourierLedgerEntry_kind_valid" CHECK ("kind" IN ('DELIVERY_CARD', 'DELIVERY_CASH', 'DELIVERY_NO_SHOW', 'CASH_HANDOVER', 'PAYOUT'))
);

CREATE UNIQUE INDEX "CourierLedgerEntry_one_per_delivery"
  ON "CourierLedgerEntry" ("deliveryId")
  WHERE "deliveryId" IS NOT NULL;

CREATE INDEX "CourierLedgerEntry_courierId_createdAt_idx" ON "CourierLedgerEntry" ("courierId", "createdAt");
CREATE INDEX "CourierLedgerEntry_kind_createdAt_idx" ON "CourierLedgerEntry" ("kind", "createdAt");

CREATE TRIGGER "CourierLedgerEntry_append_only" BEFORE UPDATE OR DELETE ON "CourierLedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION "ledger_append_only"();

CREATE TABLE "CourierTaxiFallback" (
  "id" TEXT NOT NULL,
  "deliveryId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "customerPaidFeeSom" INTEGER NOT NULL,
  "actualTaxiSom" INTEGER,
  "dsLossSom" INTEGER,
  "paidBy" TEXT,
  "paidAt" TIMESTAMPTZ(3),
  "note" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "CourierTaxiFallback_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CourierTaxiFallback_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "CourierDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CourierTaxiFallback_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CourierTaxiFallback_customerPaid_nonneg" CHECK ("customerPaidFeeSom" >= 0),
  CONSTRAINT "CourierTaxiFallback_actualTaxi_nonneg" CHECK ("actualTaxiSom" IS NULL OR "actualTaxiSom" >= 0)
);

CREATE UNIQUE INDEX "CourierTaxiFallback_deliveryId_key" ON "CourierTaxiFallback" ("deliveryId");
CREATE INDEX "CourierTaxiFallback_paidAt_createdAt_idx" ON "CourierTaxiFallback" ("paidAt", "createdAt");
CREATE INDEX "CourierTaxiFallback_orderId_idx" ON "CourierTaxiFallback" ("orderId");
