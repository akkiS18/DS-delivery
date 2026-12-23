import { WHOLE_REFUND } from '../refunds/workflow.js';
import { Prisma, type TaxiDispatchStatus } from '@prisma/client';
import { isPaymentCleared } from '../payment/status.js';
import { db } from '../../lib/db.js';
import { isSupportAdmin } from '../support/service.js';
import { accrueCommissionTx, type AccrueResult } from '../commission/ledger.js';
import { recordTaxiDebtTx } from './ds-debt.js';
import { createNextAttempt, eligibleCompanyWhere, nextEligibleCompany } from './assignment.js';
import { TAXI_HOLD_MS, loadTaxiMode } from './mode.js';
import { calculateTaxiDueAt, canFallback, operatorTransition, type OperatorAction } from './workflow.js';
import { RECOVERABLE } from './recovery.js';

export type Transaction = Prisma.TransactionClient;
/** How long an accepted booking may wait for "Taksi yuborildi" before it is escalated (never auto-redispatched). */
export const acceptToSentSeconds = Number(process.env.TAXI_ACCEPT_TO_SENT_SECONDS ?? 900);
/** LEAD mode only (/taxi): the driver is asked this many minutes before the food is expected to be ready (about the time the driver needs to arrive). */
const leadMinutes = Number(process.env.TAXI_LEAD_MINUTES ?? 4);
if (!Number.isSafeInteger(leadMinutes) || leadMinutes < 0 || leadMinutes > 120) {
  throw new Error('TAXI_LEAD_MINUTES 0–120 oralig‘ida bo‘lsin');
}

/** Must be called from the SAME transaction that starts cooking. */
export async function scheduleTaxiWhenPreparing(
  tx: Transaction,
  order: { id: string; taxiCompanyId: string | null; createdViaBot: boolean; deliveryPreference?: string },
  prepMinutes: number,
  now: Date,
  opts: { immediate?: boolean } = {},
): Promise<void> {
  if (!order.createdViaBot) return;
  // "O‘zim olib ketaman": the customer collects the order, there is never a taxi (the dispatch trigger refuses one as well).
  if (order.deliveryPreference === 'PICKUP') return;
  // The customer allowed walking delivery: nothing is booked while cooking. The restaurant chooses at "Tayyor": self delivery (never a taxi) or a taxi,
  // which is then requested at once (`immediate`, from the MARK_READY step).
  if (order.deliveryPreference === 'WALK_OK' && !opts.immediate) return;
  const existing = await tx.taxiDispatch.count({ where: { orderId: order.id } });
  if (existing) return;
  // Dispatch is automatic: the restaurant never requests a taxi. The customer's chosen company is used; an order
  // without one gets the first eligible company (active, operator linked) so it is never left without a taxi step.
  let companyId = order.taxiCompanyId;
  if (!companyId) {
    const eligible = await tx.taxiCompany.findFirst({
      where: eligibleCompanyWhere(), orderBy: [{ name: 'asc' }, { id: 'asc' }], select: { id: true },
    });
    if (!eligible) {
      await tx.orderEvent.create({ data: { orderId: order.id, actorTelegramId: 'SYSTEM', actorType: 'SYSTEM', action: 'TAXI_NO_ELIGIBLE_COMPANY',
        fromStatus: order.deliveryPreference === 'WALK_OK' && opts.immediate ? 'READY' : 'PREPARING', toStatus: order.deliveryPreference === 'WALK_OK' && opts.immediate ? 'READY' : 'PREPARING' } });
      return;
    }
    companyId = eligible.id;
    await tx.order.update({ where: { id: order.id }, data: { taxiCompanyId: companyId } });
  }
  // READY mode (default): parked until the restaurant presses "Tayyor" (advanceTaxiWhenReady). LEAD mode: a few minutes before the expected readiness.
  const hold = (await loadTaxiMode(tx)) === 'READY';
  await tx.taxiDispatch.create({
    data: { orderId: order.id, taxiCompanyId: companyId, attemptNo: 1,
      dueAt: opts.immediate ? now : hold ? new Date(now.getTime() + TAXI_HOLD_MS) : calculateTaxiDueAt(now, prepMinutes, leadMinutes), status: 'SCHEDULED' },
  });
}

/** The restaurant changed the preparation time while cooking: move a dispatch that has NOT been sent yet. A sent/claimed one is never touched. */
export async function rescheduleTaxiForPrep(tx: Transaction, orderId: string, preparingStartedAt: Date, prepMinutes: number): Promise<void> {
  if ((await loadTaxiMode(tx)) === 'READY') return; // the request waits for "Tayyor": the preparation time does not move it
  await tx.taxiDispatch.updateMany({
    where: { orderId, status: 'SCHEDULED' },
    data: { dueAt: calculateTaxiDueAt(preparingStartedAt, prepMinutes, leadMinutes) },
  });
}

/** If cooking finishes early, ask the scheduler to dispatch now. No double-send. */
export async function advanceTaxiWhenReady(tx: Transaction, orderId: string, now: Date): Promise<void> {
  await tx.taxiDispatch.updateMany({
    where: { orderId, status: 'SCHEDULED', dueAt: { gt: now } },
    data: { dueAt: now },
  });
}

export async function taxiCompanyForOperator(telegramUserId: string) {
  return db.taxiCompany.findUnique({
    where: { operatorTelegramUserId: telegramUserId },
    select: { id: true, name: true, isActive: true },
  });
}

/** The operator side of a dispatch is authorized either by the Telegram id linked to the company (bot) or, for the DS Taxi app, by the company
 *  its session belongs to. Both compare against the dispatch's OWN company, so one operator can never reach another company's requests. */
/** `actorAdminId` (owner decision 2026-12-16): a DS administrator presses the operator's button for any company (its app is down,
 *  he spoke to them by phone). Every order and dispatch check stays the same; the audit says ADMIN. */
export type TaxiActor = { actorTelegramId: string; actorCompanyId?: string; actorAdminId?: string };
const isCompanyActor = (d: { taxiCompanyId: string; taxiCompany: { operatorTelegramUserId: string | null } }, a: TaxiActor): boolean =>
  a.actorAdminId !== undefined ? isSupportAdmin(a.actorAdminId)
    : a.actorCompanyId !== undefined ? d.taxiCompanyId === a.actorCompanyId : d.taxiCompany.operatorTelegramUserId === a.actorTelegramId;
const actorTypeOf = (a: TaxiActor): 'ADMIN' | 'TAXI_OPERATOR' => (a.actorAdminId !== undefined ? 'ADMIN' : 'TAXI_OPERATOR');

export async function taxiDispatchDetails(telegramUserId: string, dispatchId: string, companyId?: string) {
  return db.taxiDispatch.findFirst({
    where: { id: dispatchId, taxiCompany: companyId !== undefined ? { id: companyId } : { operatorTelegramUserId: telegramUserId } },
    include: {
      taxiCompany: { select: { name: true, operatorTelegramUserId: true } },
      order: { include: {
        restaurant: { select: { name: true, pickupAddress: true, pickupPhone: true } },
        customer: { select: { displayName: true } },
      } },
    },
  });
}

export type TaxiActionResult = {
  changed: boolean;
  finalStatus: TaxiDispatchStatus | 'STALE';
  fallbackCompany: string | null;
  nextDispatchId: string | null;
};

/** Locks the order row to serialize operator replies, then CASes this dispatch.
 *  Only an explicit NO_TAXI reply permits a consented fallback.
 *  Timeout never silently causes a second car to be dispatched.
 */
export async function respondToTaxi(input: {
  actorTelegramId: string;
  actorCompanyId?: string;
  actorAdminId?: string;
  dispatchId: string;
  action: OperatorAction;
}): Promise<TaxiActionResult> {
  return db.$transaction(async tx => {
    const candidate = await tx.taxiDispatch.findUnique({ where: { id: input.dispatchId }, select: { orderId: true } });
    if (!candidate) throw new Error('TAKSI_SOROVI_TOPILMADI');
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${candidate.orderId} FOR UPDATE`;
    const dispatch = await tx.taxiDispatch.findUnique({
      where: { id: input.dispatchId },
      include: { taxiCompany: true, order: true },
    });
    if (!dispatch || !isCompanyActor(dispatch, input)) {
      throw new Error('TAKSI_OPERATOR_RUXSAT_YOQ');
    }
    if (!['REQUESTED', 'ACCEPTED', 'CANCELLATION_PENDING', 'NEEDS_HELP'].includes(dispatch.status)) {
      return { changed: false, finalStatus: 'STALE', fallbackCompany: null, nextDispatchId: null };
    }
    // PREPARING/READY are deliberately independent from taxi dispatch status.
    if (!['PREPARING', 'READY'].includes(dispatch.order.status)) {
      throw new Error('BUYURTMA_YETKAZISH_UCHUN_FAOL_EMAS');
    }
    let to: 'ACCEPTED' | 'ASSIGNED' | 'DECLINED';
    try { to = operatorTransition(dispatch.status, input.action); }
    catch (err) {
      // A repeated or out-of-order button (e.g. accepting twice) is stale, not an application error.
      if (err instanceof Error && err.message === 'TAKSI_SOROVI_ESKIRGAN') {
        return { changed: false, finalStatus: 'STALE', fallbackCompany: null, nextDispatchId: null };
      }
      throw err;
    }
    const now = new Date();
    const result = await tx.taxiDispatch.updateMany({
      where: { id: dispatch.id, status: dispatch.status },
      data: {
        status: to, respondedAt: now, customerNotifiedAt: null, staffNotifiedAt: null, adminNotifiedAt: null,
        ...(to === 'ACCEPTED' ? { acceptedAt: now, acceptedBy: input.actorTelegramId, expiresAt: new Date(now.getTime() + acceptToSentSeconds * 1000) } : {}),
        ...(to === 'ASSIGNED' ? { dispatchedAt: now, dispatchedBy: input.actorTelegramId, expiresAt: null } : {}),
      },
    });
    if (result.count !== 1) return { changed: false, finalStatus: 'STALE', fallbackCompany: null, nextDispatchId: null };
    await tx.orderEvent.create({
      data: {
        orderId: dispatch.orderId, actorTelegramId: input.actorTelegramId, actorType: actorTypeOf(input),
        action: input.action === 'ACCEPT' ? 'TAXI_ACCEPTED' : input.action === 'SENT' ? 'TAXI_DRIVER_SENT' : 'TAXI_NOT_AVAILABLE',
        fromStatus: dispatch.order.status, toStatus: dispatch.order.status,
        details: { companyId: dispatch.taxiCompanyId, companyName: dispatch.taxiCompany.name, attemptNo: dispatch.attemptNo },
      },
    });
    if (to === 'ASSIGNED') await recordTaxiDebtTx(tx, dispatch.orderId);
    if (to !== 'DECLINED' || !canFallback(dispatch.order.allowTaxiFallback, input.action === 'NO_TAXI')) {
      return { changed: true, finalStatus: to, fallbackCompany: null, nextDispatchId: null };
    }
    // Explicit "no driver sent" + fallback allowed: the next not-yet-tried eligible company, same rule everywhere (assignment.ts).
    const next = await nextEligibleCompany(tx, dispatch.orderId);
    if (!next) return { changed: true, finalStatus: to, fallbackCompany: null, nextDispatchId: null };
    const upcoming = await createNextAttempt(tx, dispatch.orderId, next.id);
    await tx.orderEvent.create({
      data: {
        orderId: dispatch.orderId, actorTelegramId: 'SYSTEM', actorType: 'SYSTEM',
        action: 'TAXI_FALLBACK_SCHEDULED', fromStatus: dispatch.order.status, toStatus: dispatch.order.status,
        details: { fromCompanyId: dispatch.taxiCompanyId, toCompanyId: next.id, attemptNo: upcoming.attemptNo },
      },
    });
    return { changed: true, finalStatus: to, fallbackCompany: next.name, nextDispatchId: upcoming.id };
  });
}

export type DeliveryResult =
  | { changed: true; orderNumber: number; orderCode: string; commission: AccrueResult }
  | { changed: false; orderNumber: number; orderCode: string; reason: 'ALREADY_DELIVERED' };

/**
 * The operator says the driver is at the customer's door. News for the customer (a push), not a step of the workflow: the dispatch stays ASSIGNED,
 * the order stays READY and nothing is delivered or paid by it. Only for a sent taxi with ready food; a repeat changes nothing.
 */
export async function markTaxiArrived(input: { actorTelegramId: string; actorCompanyId?: string; actorAdminId?: string; dispatchId: string }): Promise<{ changed: boolean; orderCode: string }> {
  return db.$transaction(async tx => {
    const dispatch = await tx.taxiDispatch.findUnique({ where: { id: input.dispatchId }, include: { taxiCompany: true, order: { select: { id: true, code: true, status: true } } } });
    if (!dispatch || !isCompanyActor(dispatch, input)) throw new Error('TAKSI_OPERATOR_RUXSAT_YOQ');
    const { order } = dispatch;
    if (dispatch.arrivedAt) return { changed: false, orderCode: order.code };
    if (dispatch.status !== 'ASSIGNED') throw new Error('TAKSI_HALI_YUBORILMAGAN');
    if (order.status !== 'READY') throw new Error('BUYURTMA_HALI_TAYYOR_EMAS');
    const now = new Date();
    const { count } = await tx.taxiDispatch.updateMany({
      where: { id: dispatch.id, status: 'ASSIGNED', arrivedAt: null, order: { status: 'READY' } },
      data: { arrivedAt: now, arrivedBy: input.actorTelegramId },
    });
    if (count !== 1) return { changed: false, orderCode: order.code };
    await tx.orderEvent.create({ data: {
      orderId: order.id, actorTelegramId: input.actorTelegramId, actorType: actorTypeOf(input), action: 'TAXI_ARRIVED',
      fromStatus: order.status, toStatus: order.status, details: { companyId: dispatch.taxiCompanyId, dispatchId: dispatch.id, attemptNo: dispatch.attemptNo },
    } });
    return { changed: true, orderCode: order.code };
  });
}

/**
 * The ONLY place that turns a dispatched taxi into a delivered order (Stage 7A contract): the assigned company's linked
 * operator confirms, the order moves READY -> COMPLETED with an immutable OrderEvent, and the flat commission is accrued
 * in the same transaction (eligibility - non-test, restaurant-verified payment, no refund - is decided by the ledger, so a
 * MOCK order completes without any commission). Serialized by the order row lock; a repeat is a no-op.
 * Errors: TAKSI_SOROVI_TOPILMADI, TAKSI_OPERATOR_RUXSAT_YOQ (also for another company's operator),
 * TAKSI_HALI_YUBORILMAGAN, BUYURTMA_HALI_TAYYOR_EMAS, BUYURTMA_BEKOR_QILINGAN, QAYTARISH_JARAYONIDA, TOLOV_TASDIQLANMAGAN.
 */
export async function completeDelivery(input: { actorTelegramId: string; actorCompanyId?: string; actorAdminId?: string; dispatchId: string }): Promise<DeliveryResult> {
  return db.$transaction(async tx => {
    const candidate = await tx.taxiDispatch.findUnique({ where: { id: input.dispatchId }, select: { orderId: true } });
    if (!candidate) throw new Error('TAKSI_SOROVI_TOPILMADI');
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${candidate.orderId} FOR UPDATE`;
    const dispatch = await tx.taxiDispatch.findUnique({
      where: { id: input.dispatchId },
      include: {
        taxiCompany: true,
        order: { include: { payment: { select: { status: true, isTest: true } }, refundRequests: { where: WHOLE_REFUND, select: { status: true } } } },
      },
    });
    // Owner decision 2026-11-29: only the taxi operator closes a delivery. The 20-minute automatic "Yetkazildi" (2026-10-31) was removed.
    // Owner decision 2026-12-16: a DS administrator may close it too (a person who checked by phone; never automation).
    if (!dispatch || !isCompanyActor(dispatch, input)) throw new Error('TAKSI_OPERATOR_RUXSAT_YOQ');
    const order = dispatch.order;
    if (dispatch.status === 'DELIVERED') return { changed: false, orderNumber: order.number, orderCode: order.code, reason: 'ALREADY_DELIVERED' };
    const fromRecoverable = input.actorAdminId !== undefined && (RECOVERABLE as readonly string[]).includes(dispatch.status);
    if (dispatch.status !== 'ASSIGNED' && !fromRecoverable) throw new Error('TAKSI_HALI_YUBORILMAGAN');
    if (fromRecoverable) {
      const newer = await tx.taxiDispatch.count({ where: { orderId: dispatch.orderId, attemptNo: { gt: dispatch.attemptNo } } });
      if (newer > 0) throw new Error('TAKSI_SOROVI_ESKIRGAN');
    }
    if (['CANCELLATION_REQUESTED', 'CANCELLED', 'CUSTOMER_CANCELLED'].includes(order.status)) throw new Error('BUYURTMA_BEKOR_QILINGAN');
    if (order.refundRequests.some(r => r.status !== 'REJECTED')) throw new Error('QAYTARISH_JARAYONIDA');
    if (order.status !== 'READY') throw new Error('BUYURTMA_HALI_TAYYOR_EMAS');
    if (!isPaymentCleared(order.payment?.status)) throw new Error('TOLOV_TASDIQLANMAGAN');
    const now = new Date();
    const moved = await tx.taxiDispatch.updateMany({
      where: { id: dispatch.id, status: dispatch.status },
      data: {
        status: 'DELIVERED', deliveredAt: now, deliveredBy: input.actorTelegramId, expiresAt: null, customerNotifiedAt: null, staffNotifiedAt: null,
        ...(fromRecoverable ? { dispatchedAt: now, dispatchedBy: input.actorTelegramId, respondedAt: now } : {}),
      },
    });
    const done = await tx.order.updateMany({ where: { id: order.id, status: 'READY' }, data: { status: 'COMPLETED' } });
    if (moved.count !== 1 || done.count !== 1) throw new Error('TAKSI_SOROVI_ESKIRGAN');
    await tx.orderEvent.create({ data: {
      orderId: order.id, actorTelegramId: input.actorTelegramId, actorType: actorTypeOf(input),
      action: 'DELIVERY_CONFIRMED',
      fromStatus: 'READY', toStatus: 'COMPLETED',
      details: { companyId: dispatch.taxiCompanyId, companyName: dispatch.taxiCompany.name, dispatchId: dispatch.id, attemptNo: dispatch.attemptNo,
        confirmedAt: now.toISOString(), mock: order.paymentIsTest, ...(fromRecoverable ? { fromStatusDispatch: dispatch.status } : {}) },
    } });
    const commission = await accrueCommissionTx(tx, order.id, { id: 'delivery-confirmation', type: 'SYSTEM' });
    return { changed: true, orderNumber: order.number, orderCode: order.code, commission };
  });
}
