import { WHOLE_REFUND } from '../refunds/workflow.js';
import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { accrueCommissionTx } from '../commission/ledger.js';
import { doorSom, dsPaysDriver } from '../courier/door-fare.js';
import { priceDelivery } from '../courier/quote.js';
import { recordDeliveryLedgerTx, recordTaxiFallbackExpenseTx } from '../courier/ledger.js';
import { dsShareSom } from '../courier/pricing.js';
import { loadCourierSettings } from '../courier/settings.js';
import { isProdRealMode } from '../courier/test-order.js';
import { isBlocked } from '../courier/watchdog-rules.js';
import { isPaymentCleared } from '../payment/status.js';
import { createNextAttempt, reassignableCompanies } from '../taxi/assignment.js';
import type { AdminActResult } from './service.js';

const OPEN_REFUND = ['REQUESTED', 'APPROVED', 'SENT', 'DISPUTED'];
const ACTIVE_TAXI_STATUSES = ['SCHEDULED', 'SENDING', 'REQUESTED', 'ACCEPTED', 'CANCELLATION_PENDING', 'NEEDS_HELP', 'ASSIGNED'] as const;
const OPEN_COURIER_STATUSES = ['SEARCHING', 'OFFERED', 'ASSIGNED', 'PICKED_UP'] as const;

type Tx = Prisma.TransactionClient;

async function cancelActiveTaxiDispatches(tx: Tx, orderId: string, now: Date): Promise<void> {
  await tx.taxiDispatch.updateMany({
    where: { orderId, status: { in: [...ACTIVE_TAXI_STATUSES] } },
    data: { status: 'CANCELLED', respondedAt: now, expiresAt: null, leaseAt: null },
  });
}

async function lockOrder(tx: Tx, orderId: string): Promise<boolean> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
  return locked.length > 0;
}

const hasOpenRefund = (refunds: ReadonlyArray<{ status: string }>): boolean =>
  refunds.some(r => OPEN_REFUND.includes(r.status));

/**
 * Assigns an active, unblocked DS courier directly to a paid active order (from taxi, self-delivery, or another courier).
 * Advisory-locks the courier first (matching adminAssignCourier lock order) then locks the Order row.
 */
export async function adminAssignOrderCourier(input: {
  adminTelegramId: string;
  orderId: string;
  expectedStatus: string;
  courierId: string;
  deliveryFeeSom?: number | undefined;
}): Promise<AdminActResult> {
  const now = new Date();
  const label = `admin:${input.adminTelegramId}`;
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7054, hashtext(${input.courierId}))`;
    if (!(await lockOrder(tx, input.orderId))) return { ok: false, httpStatus: 404, error: 'NOT_FOUND' };

    const [order, courier] = await Promise.all([
      tx.order.findUniqueOrThrow({
        where: { id: input.orderId },
        select: {
          id: true, status: true, totalSom: true, deliveryMode: true, deliveryPreference: true,
          deliveryLat: true, deliveryLng: true, courierFeeSom: true, courierDsShareSom: true, taxiFareSom: true, fareOnCardSom: true,
          restaurant: { select: { pickupLat: true, pickupLng: true } },
          payment: { select: { method: true, status: true } },
          refundRequests: { where: WHOLE_REFUND, select: { status: true } },
          courierDeliveries: { where: { status: { in: [...OPEN_COURIER_STATUSES] } }, select: { id: true, status: true }, take: 1 },
        },
      }),
      tx.courier.findUnique({
        where: { id: input.courierId },
        select: { id: true, name: true, isActive: true, transport: true, blockedUntil: true },
      }),
    ]);

    if (order.status !== input.expectedStatus) return { ok: false, httpStatus: 409, error: 'STALE', status: order.status };
    if (!['PREPARING', 'READY'].includes(order.status) || order.deliveryPreference === 'PICKUP'
      || !isPaymentCleared(order.payment?.status) || hasOpenRefund(order.refundRequests)) {
      return { ok: false, httpStatus: 409, error: 'INVALID_STATE', status: order.status };
    }
    if (!courier) return { ok: false, httpStatus: 404, error: 'COURIER_NOT_FOUND' };
    if (!courier.isActive) return { ok: false, httpStatus: 409, error: 'COURIER_INACTIVE' };
    if (isBlocked(courier.blockedUntil, now)) return { ok: false, httpStatus: 409, error: 'COURIER_BLOCKED' };

    const settings = await loadCourierSettings(tx);
    let feeSom: number;
    let dsShareKnown: number | null = null; // the km tariff takes no share from the surcharge
    if (input.deliveryFeeSom !== undefined) {
      feeSom = input.deliveryFeeSom;
    } else if (order.courierFeeSom !== null) {
      feeSom = order.courierFeeSom;
      dsShareKnown = order.courierDsShareSom;
    } else if (order.taxiFareSom !== null) {
      // The customer was told this price at checkout: another carrier does not change it.
      feeSom = order.taxiFareSom;
      const q = order.deliveryLat !== null && order.deliveryLng !== null
        ? await priceDelivery(tx, { restaurant: order.restaurant, customer: [order.deliveryLat, order.deliveryLng], sharePercent: settings.sharePercent, anyDistance: true }) : null;
      dsShareKnown = Math.min(q?.ok ? q.dsShareSom : feeSom, dsShareSom(feeSom, settings.sharePercent));
    } else if (order.deliveryLat !== null && order.deliveryLng !== null) {
      // The administrator chose the courier: the distance limit does not apply.
      const q = await priceDelivery(tx, { restaurant: order.restaurant, customer: [order.deliveryLat, order.deliveryLng], sharePercent: settings.sharePercent, anyDistance: true });
      feeSom = q.ok ? q.priceSom : 0;
      if (q.ok) dsShareKnown = q.dsShareSom;
    } else {
      feeSom = 0;
    }

    const dsShare = dsShareKnown ?? (feeSom > 0 ? dsShareSom(feeSom, settings.sharePercent) : 0);
    const isCash = order.payment?.method === 'CASH';
    const paidCourierByCard = !isCash && order.deliveryPreference === 'COURIER' && order.taxiFareSom === null && order.fareOnCardSom === null;
    const foodCashSom = isCash ? order.totalSom : 0;
    const feeCashSom = paidCourierByCard ? 0 : doorSom(order, feeSom);

    await cancelActiveTaxiDispatches(tx, order.id, now);
    await tx.order.update({
      where: { id: order.id },
      data: { deliveryMode: 'COURIER', courierFeeSom: feeSom, courierDsShareSom: dsShare, selfDeliveredAt: null },
    });

    const openDelivery = order.courierDeliveries[0] ?? null;
    if (openDelivery) {
      await tx.courierOffer.updateMany({
        where: { deliveryId: openDelivery.id, status: 'PENDING' },
        data: { status: 'CANCELLED', respondedAt: now },
      });
      await tx.courierDelivery.update({
        where: { id: openDelivery.id },
        data: {
          status: 'ASSIGNED', courierId: courier.id, assignedAt: now,
          pickedUpAt: null, pickedUpLat: null, pickedUpLng: null,
          arrivedAt: null, arrivedLat: null, arrivedLng: null,
          transport: courier.transport, deliveryFeeSom: feeSom, dsShareSom: dsShare, foodCashSom, feeCashSom,
          silentAlertedAt: null, silentEscalatedAt: null, pickupLateAlertedAt: null, deliveryLateAlertedAt: null,
        },
      });
    } else {
      await tx.courierDelivery.create({
        data: {
          orderId: order.id, status: 'ASSIGNED', courierId: courier.id, assignedAt: now,
          transport: courier.transport, deliveryFeeSom: feeSom, dsShareSom: dsShare, foodCashSom, feeCashSom, searchStartedAt: now,
        },
      });
    }

    await tx.orderEvent.create({
      data: {
        orderId: order.id, actorTelegramId: label, actorType: 'ADMIN', action: 'COURIER_ADMIN_ASSIGNED',
        fromStatus: order.status, toStatus: order.status,
        details: { fromDeliveryMode: order.deliveryMode, courierId: courier.id, courierName: courier.name, deliveryFeeSom: feeSom },
      },
    });
    return { ok: true, status: order.status };
  });
}

/**
 * Switches a paid active order (from courier, self-delivery, or another taxi company) to a chosen active reachable taxi company.
 * Updates Order.deliveryMode to TAXI BEFORE inserting TaxiDispatch to satisfy DB trigger `taxi_dispatch_not_for_self_delivery`.
 */
export async function adminSwitchOrderToTaxi(input: {
  adminTelegramId: string;
  orderId: string;
  expectedStatus: string;
  taxiCompanyId?: string | undefined;
}): Promise<AdminActResult> {
  const now = new Date();
  const label = `admin:${input.adminTelegramId}`;
  return db.$transaction(async tx => {
    if (!(await lockOrder(tx, input.orderId))) return { ok: false, httpStatus: 404, error: 'NOT_FOUND' };

    const order = await tx.order.findUniqueOrThrow({
      where: { id: input.orderId },
      select: {
        id: true, status: true, deliveryMode: true, deliveryPreference: true, taxiCompanyId: true, paymentIsTest: true, taxiFareSom: true, fareOnCardSom: true,
        payment: { select: { method: true, status: true } },
        refundRequests: { where: WHOLE_REFUND, select: { status: true } },
        courierDeliveries: {
          where: { status: { in: [...OPEN_COURIER_STATUSES] } },
          select: { id: true, deliveryFeeSom: true },
          take: 1,
        },
      },
    });

    if (order.status !== input.expectedStatus) return { ok: false, httpStatus: 409, error: 'STALE', status: order.status };
    if (!['PREPARING', 'READY'].includes(order.status) || order.deliveryPreference === 'PICKUP'
      || !isPaymentCleared(order.payment?.status) || hasOpenRefund(order.refundRequests)) {
      return { ok: false, httpStatus: 409, error: 'INVALID_STATE', status: order.status };
    }

    const companies = await reassignableCompanies(tx);
    const company = input.taxiCompanyId
      ? companies.find(c => c.id === input.taxiCompanyId) ?? null
      : (order.taxiCompanyId ? companies.find(c => c.id === order.taxiCompanyId) : null) ?? companies[0] ?? null;
    if (!company) return { ok: false, httpStatus: 409, error: 'NO_COMPANY', status: order.status };

    const openDelivery = order.courierDeliveries[0] ?? null;
    if (openDelivery) {
      await tx.courierOffer.updateMany({
        where: { deliveryId: openDelivery.id, status: 'PENDING' },
        data: { status: 'CANCELLED', respondedAt: now },
      });
      await tx.courierDelivery.update({
        where: { id: openDelivery.id },
        data: { status: 'FALLBACK_TAXI', courierId: null },
      });
      if (dsPaysDriver(order, order.deliveryPreference === 'COURIER') && !order.paymentIsTest) {
        await recordTaxiFallbackExpenseTx(tx, {
          deliveryId: openDelivery.id, orderId: order.id, customerPaidFeeSom: order.fareOnCardSom ?? openDelivery.deliveryFeeSom,
        });
      }
    }

    await cancelActiveTaxiDispatches(tx, order.id, now);
    await tx.order.update({
      where: { id: order.id },
      data: { deliveryMode: 'TAXI', taxiCompanyId: company.id, courierDeliveredAt: null, selfDeliveredAt: null },
    });
    await createNextAttempt(tx, order.id, company.id, now);

    await tx.orderEvent.create({
      data: {
        orderId: order.id, actorTelegramId: label, actorType: 'ADMIN', action: 'ADMIN_SWITCH_TO_TAXI',
        fromStatus: order.status, toStatus: order.status,
        details: { fromDeliveryMode: order.deliveryMode, taxiCompanyId: company.id, taxiCompanyName: company.name },
      },
    });
    return { ok: true, status: order.status };
  });
}

/**
 * Advances an assigned DS Kuryer delivery (`COURIER_PICKED_UP` or `COURIER_DELIVERED`) on behalf of the courier.
 * On `COURIER_DELIVERED`, moves the order READY -> COMPLETED, accrues commission, and records the courier ledger entry.
 */
export async function adminCourierStep(input: {
  adminTelegramId: string;
  orderId: string;
  expectedStatus: string;
  action: 'COURIER_PICKED_UP' | 'COURIER_DELIVERED';
}): Promise<AdminActResult> {
  const now = new Date();
  const label = `admin:${input.adminTelegramId}`;
  return db.$transaction(async tx => {
    if (!(await lockOrder(tx, input.orderId))) return { ok: false, httpStatus: 404, error: 'NOT_FOUND' };

    const order = await tx.order.findUniqueOrThrow({
      where: { id: input.orderId },
      select: {
        id: true, status: true, deliveryMode: true, paymentIsTest: true,
        payment: { select: { status: true } },
        refundRequests: { where: WHOLE_REFUND, select: { status: true } },
        courierDeliveries: {
          where: { status: { in: ['ASSIGNED', 'PICKED_UP'] }, courierId: { not: null } },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true, status: true, courierId: true, pickedUpAt: true,
            deliveryFeeSom: true, dsShareSom: true, foodCashSom: true, feeCashSom: true,
          },
        },
      },
    });

    if (order.status !== input.expectedStatus) return { ok: false, httpStatus: 409, error: 'STALE', status: order.status };
    if (order.deliveryMode !== 'COURIER' || !isPaymentCleared(order.payment?.status) || hasOpenRefund(order.refundRequests)) {
      return { ok: false, httpStatus: 409, error: 'INVALID_STATE', status: order.status };
    }
    const d = order.courierDeliveries[0] ?? null;
    if (!d || !d.courierId) return { ok: false, httpStatus: 409, error: 'STALE', status: order.status };

    if (input.action === 'COURIER_PICKED_UP') {
      if (d.status !== 'ASSIGNED' || !['PREPARING', 'READY'].includes(order.status)) {
        return { ok: false, httpStatus: 409, error: 'INVALID_STATE', status: order.status };
      }
      await tx.courierDelivery.update({ where: { id: d.id }, data: { status: 'PICKED_UP', pickedUpAt: now } });
      await tx.orderEvent.create({
        data: {
          orderId: order.id, actorTelegramId: label, actorType: 'ADMIN', action: 'COURIER_PICKED_UP',
          fromStatus: order.status, toStatus: order.status, details: { deliveryId: d.id, courierId: d.courierId },
        },
      });
      return { ok: true, status: order.status };
    }

    if (order.status !== 'READY') return { ok: false, httpStatus: 409, error: 'INVALID_STATE', status: order.status };
    await tx.courierDelivery.update({
      where: { id: d.id },
      data: { status: 'DELIVERED', deliveredAt: now, ...(d.pickedUpAt ? {} : { pickedUpAt: now }) },
    });
    const done = await tx.order.updateMany({
      where: { id: order.id, status: 'READY' },
      data: { status: 'COMPLETED', courierDeliveredAt: now },
    });
    if (done.count !== 1) return { ok: false, httpStatus: 409, error: 'STALE', status: order.status };

    await tx.orderEvent.create({
      data: {
        orderId: order.id, actorTelegramId: label, actorType: 'ADMIN', action: 'COURIER_DELIVERY_CONFIRMED',
        fromStatus: 'READY', toStatus: 'COMPLETED',
        details: { deliveryId: d.id, courierId: d.courierId, confirmedAt: now.toISOString(), mock: order.paymentIsTest },
      },
    });
    await accrueCommissionTx(tx, order.id, { id: label, type: 'ADMIN' });
    if (!(order.paymentIsTest && isProdRealMode())) {
      await recordDeliveryLedgerTx(tx, {
        courierId: d.courierId, deliveryId: d.id, orderId: order.id, status: 'DELIVERED',
        deliveryFeeSom: d.deliveryFeeSom, dsShareSom: d.dsShareSom, foodCashSom: d.foodCashSom, feeCashSom: d.feeCashSom,
        actorId: input.adminTelegramId,
      });
    }
    return { ok: true, status: 'COMPLETED' };
  });
}

/** Reverts a READY order back to PREPARING (refused if a courier already picked up the food). */
export async function adminBackToPreparing(input: {
  adminTelegramId: string;
  orderId: string;
  expectedStatus: string;
}): Promise<AdminActResult> {
  const label = `admin:${input.adminTelegramId}`;
  return db.$transaction(async tx => {
    if (!(await lockOrder(tx, input.orderId))) return { ok: false, httpStatus: 404, error: 'NOT_FOUND' };

    const order = await tx.order.findUniqueOrThrow({
      where: { id: input.orderId },
      select: {
        id: true, status: true,
        payment: { select: { status: true } },
        refundRequests: { where: WHOLE_REFUND, select: { status: true } },
        courierDeliveries: { where: { status: 'PICKED_UP' }, select: { id: true }, take: 1 },
      },
    });

    if (order.status !== input.expectedStatus) return { ok: false, httpStatus: 409, error: 'STALE', status: order.status };
    if (order.status !== 'READY' || !isPaymentCleared(order.payment?.status)
      || hasOpenRefund(order.refundRequests) || order.courierDeliveries.length > 0) {
      return { ok: false, httpStatus: 409, error: 'INVALID_STATE', status: order.status };
    }

    await tx.order.update({ where: { id: order.id }, data: { status: 'PREPARING', readyAt: null } });
    await tx.orderEvent.create({
      data: {
        orderId: order.id, actorTelegramId: label, actorType: 'ADMIN', action: 'ADMIN_BACK_TO_PREPARING',
        fromStatus: 'READY', toStatus: 'PREPARING',
      },
    });
    return { ok: true, status: 'PREPARING' };
  });
}

/**
 * Reopens a COMPLETED order back to READY so the admin can change carrier or re-complete it.
 * Never touches append-only CommissionEntry or CourierLedgerEntry rows.
 */
export async function adminReopenOrder(input: {
  adminTelegramId: string;
  orderId: string;
  expectedStatus: string;
}): Promise<AdminActResult> {
  const now = new Date();
  const label = `admin:${input.adminTelegramId}`;
  return db.$transaction(async tx => {
    if (!(await lockOrder(tx, input.orderId))) return { ok: false, httpStatus: 404, error: 'NOT_FOUND' };

    const order = await tx.order.findUniqueOrThrow({
      where: { id: input.orderId },
      select: {
        id: true, status: true,
        refundRequests: { where: WHOLE_REFUND, select: { status: true } },
        taxiDispatches: { orderBy: { attemptNo: 'desc' }, take: 1, select: { id: true, status: true } },
        courierDeliveries: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, status: true } },
      },
    });

    if (order.status !== input.expectedStatus) return { ok: false, httpStatus: 409, error: 'STALE', status: order.status };
    if (order.status !== 'COMPLETED' || hasOpenRefund(order.refundRequests)) {
      return { ok: false, httpStatus: 409, error: 'INVALID_STATE', status: order.status };
    }

    await tx.order.update({
      where: { id: order.id },
      data: { status: 'READY', selfDeliveredAt: null, pickedUpAt: null, courierDeliveredAt: null },
    });

    const latestTaxi = order.taxiDispatches[0] ?? null;
    if (latestTaxi?.status === 'DELIVERED') {
      await tx.taxiDispatch.update({
        where: { id: latestTaxi.id },
        data: { status: 'ASSIGNED', deliveredAt: null, deliveredBy: null, customerNotifiedAt: now, staffNotifiedAt: now },
      });
    }

    let hadCourierLedger = false;
    const latestCourier = order.courierDeliveries[0] ?? null;
    if (latestCourier?.status === 'DELIVERED') {
      const ledger = await tx.courierLedgerEntry.findFirst({ where: { deliveryId: latestCourier.id }, select: { id: true } });
      if (ledger) {
        hadCourierLedger = true;
        await tx.courierDelivery.update({ where: { id: latestCourier.id }, data: { status: 'CANCELLED' } });
      } else {
        await tx.courierDelivery.update({ where: { id: latestCourier.id }, data: { status: 'ASSIGNED', deliveredAt: null } });
      }
    }

    await tx.orderEvent.create({
      data: {
        orderId: order.id, actorTelegramId: label, actorType: 'ADMIN', action: 'ADMIN_REOPEN_ORDER',
        fromStatus: 'COMPLETED', toStatus: 'READY', details: { hadCourierLedger },
      },
    });
    return { ok: true, status: 'READY' };
  });
}
