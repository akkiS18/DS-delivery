-- "Bitta taom tugagan" (owner 2026-12-22): the kitchen says which dish of an open order ran out; the customer changes the order or cancels it.
-- Additive: one new table, one new refund kind. Order.totalSom of a CARD order never changes: the money given back is a RefundRequest of kind PARTIAL
-- and an extra payment is a Payment of its own (no orderId, like a reservation deposit), so every existing sum over orders and payments stays right.
-- A CASH order has no money yet: its total and lines are simply corrected.
CREATE TABLE "OrderShortage" (
 "id" TEXT NOT NULL,
 "orderId" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'ASKED',
 "missing" JSONB NOT NULL,
 "askedBy" TEXT NOT NULL,
 "askedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "answerBy" TIMESTAMPTZ(3) NOT NULL,
 "answeredBy" TEXT,
 "answeredAt" TIMESTAMPTZ(3),
 "draft" JSONB,
 "oldTotalSom" INTEGER NOT NULL,
 "newTotalSom" INTEGER,
 "refundSom" INTEGER NOT NULL DEFAULT 0,
 "extraSom" INTEGER NOT NULL DEFAULT 0,
 "feeDeltaSom" INTEGER NOT NULL DEFAULT 0,
 "topUpPaymentId" TEXT,
 "refundRequestId" TEXT,
 "restaurantSeenAt" TIMESTAMPTZ(3),
 CONSTRAINT "OrderShortage_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "OrderShortage_status_check" CHECK ("status" IN ('ASKED','PAYING','KEPT','CANCELLED','VOID')),
 CONSTRAINT "OrderShortage_money_check" CHECK ("refundSom" >= 0 AND "extraSom" >= 0 AND NOT ("refundSom" > 0 AND "extraSom" > 0)),
 CONSTRAINT "OrderShortage_paying_needs_payment" CHECK ("status" <> 'PAYING' OR ("topUpPaymentId" IS NOT NULL AND "draft" IS NOT NULL)),
 CONSTRAINT "OrderShortage_answered" CHECK ("status" NOT IN ('KEPT','CANCELLED') OR ("answeredBy" IS NOT NULL AND "answeredAt" IS NOT NULL))
);
CREATE INDEX "OrderShortage_orderId_askedAt_idx" ON "OrderShortage"("orderId","askedAt");
CREATE INDEX "OrderShortage_status_answerBy_idx" ON "OrderShortage"("status","answerBy");
-- One open question per order; a payment or a refund belongs to one answer.
CREATE UNIQUE INDEX "OrderShortage_one_open_per_order" ON "OrderShortage"("orderId") WHERE "status" IN ('ASKED','PAYING');
CREATE UNIQUE INDEX "OrderShortage_topUpPaymentId_key" ON "OrderShortage"("topUpPaymentId");
CREATE UNIQUE INDEX "OrderShortage_refundRequestId_key" ON "OrderShortage"("refundRequestId");
ALTER TABLE "OrderShortage" ADD CONSTRAINT "OrderShortage_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderShortage" ADD CONSTRAINT "OrderShortage_topUpPaymentId_fkey" FOREIGN KEY ("topUpPaymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OrderShortage" ADD CONSTRAINT "OrderShortage_refundRequestId_fkey" FOREIGN KEY ("refundRequestId") REFERENCES "RefundRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A partial refund does not cancel the order: it must not take the place of a later refund of the whole order.
ALTER TABLE "RefundRequest" DROP CONSTRAINT "RefundRequest_kind_check";
ALTER TABLE "RefundRequest" ADD CONSTRAINT "RefundRequest_kind_check" CHECK ("kind" IN ('CUSTOMER_CANCEL','RESTAURANT_CANCEL','PARTIAL'));
DROP INDEX "RefundRequest_one_open_per_order";
CREATE UNIQUE INDEX "RefundRequest_one_open_per_order" ON "RefundRequest"("orderId") WHERE "status" IN ('REQUESTED','APPROVED','SENT','DISPUTED') AND "kind" <> 'PARTIAL';
DROP INDEX "RefundRequest_one_per_payment";
CREATE UNIQUE INDEX "RefundRequest_one_per_payment" ON "RefundRequest"("paymentId") WHERE "status" IN ('REQUESTED','APPROVED','SENT','DISPUTED','CONFIRMED') AND "kind" <> 'PARTIAL';

-- Same guard as 20261102000200_cash_commission_guard, one change: a PARTIAL refund leaves a delivered order that still owes the platform fee.
CREATE OR REPLACE FUNCTION "commission_entry_guard"() RETURNS trigger AS $$
DECLARE o RECORD; p RECORD;
BEGIN
  SELECT "status"::text AS st, "restaurantId" AS rid, "paymentIsTest" AS ptest, "totalSom" AS total
    INTO o FROM "Order" WHERE "id" = NEW."orderId";
  IF NOT FOUND OR o.st <> 'COMPLETED' THEN
    RAISE EXCEPTION 'COMMISSION_ORDER_NOT_COMPLETED' USING ERRCODE = 'check_violation';
  END IF;
  IF o.rid <> NEW."restaurantId" OR o.ptest OR o.total <> NEW."orderTotalSom" THEN
    RAISE EXCEPTION 'COMMISSION_ORDER_MISMATCH' USING ERRCODE = 'check_violation';
  END IF;
  SELECT "orderId" AS oid, "status" AS st, "isTest" AS itest INTO p FROM "Payment" WHERE "id" = NEW."paymentId";
  IF NOT FOUND OR p.oid IS DISTINCT FROM NEW."orderId" OR p.st NOT IN ('CONFIRMED_MANUAL', 'CASH_ACCEPTED') OR p.itest THEN
    RAISE EXCEPTION 'COMMISSION_PAYMENT_NOT_VERIFIED' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "OrderEvent" e WHERE e."id" = NEW."proofEventId" AND e."orderId" = NEW."orderId" AND e."toStatus"::text = 'COMPLETED') THEN
    RAISE EXCEPTION 'COMMISSION_NO_DELIVERY_PROOF' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM "RefundRequest" r WHERE r."orderId" = NEW."orderId" AND r."status" <> 'REJECTED' AND r."kind" <> 'PARTIAL') THEN
    RAISE EXCEPTION 'COMMISSION_REFUND_EXISTS' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
