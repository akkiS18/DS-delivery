import { customerWhere } from '../../lib/customer-owner.js';
import { Prisma, type OrderStatus } from '@prisma/client';
import { db } from '../../lib/db.js';
import type { PaymentEngineV3 } from '../payment/engine.js';
import { isSupportAdmin } from '../support/service.js';
import {
  CUSTOMER_REASONS, REJECT_REASONS, RESTAURANT_REASONS, WHOLE_REFUND, canRefundTransition, cancellationPlan, isPlatformHeld, paymentAllowsRefund,
  resolveRefundAmount, validateAdminNote, validateBankReference, type RefundActor, type RefundStatus,
} from './workflow.js';
import type { StoredReceipt } from './receipts.js';
import { CASH_ACCEPTED } from '../payment/method.js';
import { ORDER_REPLACED, UNPAID_CANCELLED, cleanCancelNote } from '../orders/cancel-event.js';
import { closeShortageForCancel, shortageMoney } from '../order-shortage/state.js';

type Tx = Prisma.TransactionClient;

async function lockOrder(tx: Tx, orderId: string): Promise<string | null> {
  const rows = await tx.$queryRaw<Array<{ status: string }>>`SELECT "status"::text AS status FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
  return rows[0]?.status ?? null;
}
async function refundEvent(tx: Tx, refundId: string, actorId: string, actorType: string, action: string,
  fromStatus: string | null, toStatus: string | null, details?: Prisma.InputJsonValue) {
  await tx.refundEvent.create({ data: { refundId, actorId, actorType, action, fromStatus, toStatus, ...(details ? { details } : {}) } });
}
/** Scheduled taxi requests are cancelled; anything already sent to an operator cannot be undone here and is only flagged. */
async function neutralizeTaxi(tx: Tx, orderId: string): Promise<{ cancelledScheduled: number; active: boolean }> {
  const { count } = await tx.taxiDispatch.updateMany({ where: { orderId, status: 'SCHEDULED' }, data: { status: 'CANCELLED' } });
  const active = await tx.taxiDispatch.count({
    where: { orderId, status: { in: ['SENDING', 'REQUESTED', 'CANCELLATION_PENDING', 'ASSIGNED', 'NEEDS_HELP'] } },
  });
  return { cancelledScheduled: count, active: active > 0 };
}

// ---------------------------------------------------------------- unpaid cancellation (customer)
export type CancelUnpaidResult =
  | { result: 'CANCELLED' } | { result: 'NOT_FOUND' } | { result: 'USE_REFUND_REQUEST' }
  | { result: 'NOT_CANCELLABLE'; status: string };

/** Customer cancels an accepted order whose payment attempt is still open (nothing matched). Runs under the payment
 *  lock, so it is serialized with Gmail matching: either the match wins (order is then a paid order and this returns
 *  USE_REFUND_REQUEST) or the open attempt is cancelled first and a late transfer becomes a manual-review item. */
export async function cancelUnpaidOrder(engine: PaymentEngineV3, input: { telegramUserId: string; orderId: string; customerId?: string; /** What the customer answered (statistics). */ reasonCode?: string | undefined; note?: string | undefined }): Promise<CancelUnpaidResult> {
  // For a guest session `telegramUserId` is only the audit label ("guest:<customerId>"); ownership is decided by customerId.
  const owned = await db.order.findFirst({ where: { id: input.orderId, customer: customerWhere(input.customerId ? { customerId: input.customerId } : input.telegramUserId) }, select: { id: true } });
  if (!owned) return { result: 'NOT_FOUND' };
  return engine.runLocked(tx => cancelUnpaidWithin(engine, tx, { orderId: owned.id, actorLabel: input.telegramUserId, reasonCode: input.reasonCode, note: input.note }));
}

/** The cancellation itself. Call inside PaymentEngineV3.runLocked (or a checkout, which holds the same lock), for an order whose owner is already checked.
 *  replacedBy: the customer did not give up, the same dishes are ordered again in this very transaction (orders/replace.ts); audited as ORDER_REPLACED. */
export async function cancelUnpaidWithin(engine: PaymentEngineV3, tx: Tx, input: {
  orderId: string; actorLabel: string; reasonCode?: string | undefined; note?: string | undefined; replacedBy?: 'CASH' | 'PICKUP' | undefined;
}): Promise<CancelUnpaidResult> {
  const now = new Date();
  const status = await lockOrder(tx, input.orderId);
  if (status === null) return { result: 'NOT_FOUND' };
  const plan = cancellationPlan(status, 'CUSTOMER');
  if (plan.kind === 'REFUND') return { result: 'USE_REFUND_REQUEST' };
  if (plan.kind !== 'UNPAID') return { result: 'NOT_CANCELLABLE', status };
  const pay = await engine.cancelOpenPayment(tx, input.orderId, now, { type: 'CUSTOMER', id: input.actorLabel });
  if (!pay.cancelled && pay.status !== null) return { result: 'NOT_CANCELLABLE', status: pay.status };
  const { count } = await tx.order.updateMany({
    where: { id: input.orderId, status: 'PAYMENT_PENDING' },
    // The code stays the same for every unpaid cancellation (the news and the reports rely on it); the customer's answer is in the event.
    data: { status: 'CANCELLED', cancelledAt: now, cancelledBy: input.actorLabel, cancelReason: 'CUSTOMER_UNPAID', customerLastNotifiedStatus: null },
  });
  if (count !== 1) return { result: 'NOT_CANCELLABLE', status };
  const note = cleanCancelNote(input.note);
  await tx.orderEvent.create({ data: {
    orderId: input.orderId, actorTelegramId: input.actorLabel, actorType: 'CUSTOMER', action: input.replacedBy ? ORDER_REPLACED : UNPAID_CANCELLED,
    fromStatus: 'PAYMENT_PENDING', toStatus: 'CANCELLED',
    details: { paymentStatus: pay.status, ...(input.reasonCode ? { reasonCode: input.reasonCode } : {}), ...(note ? { note } : {}), ...(input.replacedBy ? { replacedBy: input.replacedBy } : {}) },
  } });
  return { result: 'CANCELLED' };
}

// ---------------------------------------------------------------- cancellation of a paid order -> refund request
export type RequestResult =
  | { result: 'REQUESTED' | 'APPROVED'; refundId: string; number: number }
  | { result: 'NOT_FOUND' } | { result: 'ALREADY_REQUESTED'; number: number }
  | { result: 'USE_UNPAID_CANCEL' } | { result: 'USE_WAITING_CANCEL' }
  | { result: 'NOT_ALLOWED'; status: string };

/** CUSTOMER: asks the restaurant to cancel; the order goes to CANCELLATION_REQUESTED and stays frozen (no verify,
 *  start-cooking or ready transition can succeed) until the restaurant decides.
 *  RESTAURANT_STAFF: cancels its own verified order; the refund is created already APPROVED and the order is CANCELLED.
 *  Ownership is checked by Telegram id inside the same transaction; the order row is locked so a concurrent
 *  payment verification, cooking start or taxi dispatch sees exactly one consistent state. */
export async function requestCancellation(input: {
  actorType: 'CUSTOMER' | 'RESTAURANT_STAFF'; actorTelegramId: string; orderId: string; reasonCode: string; note?: string;
  /** Restaurant app: scope the restaurant by its authenticated id instead of a staff Telegram id (actorTelegramId is then
   *  only the audit label, e.g. "restaurant-api:<id>"). */
  restaurantId?: string;
  /** Customer scope for an Android guest session (actorTelegramId is then only the audit label). */
  customerId?: string;
  /** A dish ran out and the customer (or an administrator for them) chose to cancel: the restaurant's rules apply, the audit names who chose. */
  onBehalf?: { id: string; type: 'CUSTOMER' | 'ADMIN' };
}): Promise<RequestResult> {
  const allowed: readonly string[] = input.actorType === 'CUSTOMER' ? CUSTOMER_REASONS : RESTAURANT_REASONS;
  if (!allowed.includes(input.reasonCode)) throw new Error('SABAB_NOTOGRI');
  const note = input.note?.trim().slice(0, 300) || undefined;
  try {
    return await db.$transaction(async (tx): Promise<RequestResult> => {
      const now = new Date();
      const order = await tx.order.findFirst({
        where: { id: input.orderId, ...(input.actorType === 'CUSTOMER'
          ? { customer: customerWhere(input.customerId ? { customerId: input.customerId } : input.actorTelegramId) }
          : { createdViaBot: true, restaurant: input.restaurantId ? { id: input.restaurantId } : { staffTelegramUserId: input.actorTelegramId } }) },
        include: { payment: true },
      });
      if (!order) return { result: 'NOT_FOUND' };
      const status = await lockOrder(tx, order.id);
      if (status === null) return { result: 'NOT_FOUND' };
      const open = await tx.refundRequest.findFirst({ where: { orderId: order.id, ...WHOLE_REFUND, status: { in: ['REQUESTED', 'APPROVED', 'SENT', 'DISPUTED'] } }, select: { number: true } });
      if (open) return { result: 'ALREADY_REQUESTED', number: open.number };
      const plan = cancellationPlan(status, input.actorType, order.prepChosenMinutes !== null);
      if (plan.kind === 'UNPAID') return { result: 'USE_UNPAID_CANCEL' };
      if (plan.kind === 'WAITING') return { result: 'USE_WAITING_CANCEL' };
      if (plan.kind === 'DENIED') return { result: 'NOT_ALLOWED', status };
      const pay = await tx.payment.findUnique({ where: { orderId: order.id } }); // re-read after the lock
      if (!pay || !paymentAllowsRefund(pay.status, input.actorType)) return { result: 'NOT_ALLOWED', status };
      const staff = input.actorType === 'RESTAURANT_STAFF';
      // An open "a dish ran out" question is closed with the order; while the difference is being paid nothing can be cancelled.
      if (!(await closeShortageForCancel(tx, order.id, { customer: !!input.onBehalf, label: input.actorTelegramId }, now))) return { result: 'NOT_ALLOWED', status };
      // What is left to give back: earlier partial refunds are out, extra payments are in.
      const moved0 = await shortageMoney(tx, order.id);
      const backTiyin = pay.amountTiyin + BigInt(moved0.extraSom - moved0.refundSom) * 100n;
      const who = input.onBehalf?.type ?? input.actorType;
      const refund = await tx.refundRequest.create({ data: {
        orderId: order.id, paymentId: pay.id, kind: staff ? 'RESTAURANT_CANCEL' : 'CUSTOMER_CANCEL',
        status: staff ? 'APPROVED' : 'REQUESTED', reasonCode: input.reasonCode, reasonNote: note ?? null,
        paidAmountTiyin: backTiyin, approvedAmountTiyin: staff ? backTiyin : null,
        orderStatusBefore: status, paymentStatusAtRequest: pay.status,
        requestedBy: input.actorTelegramId, requestedByType: who,
        ...(staff ? { decidedBy: input.actorTelegramId, decidedAt: now } : {}),
      } });
      let taxiActive = false;
      if (staff) {
        const taxi = await neutralizeTaxi(tx, order.id);
        taxiActive = taxi.active;
        await tx.refundRequest.update({ where: { id: refund.id }, data: { taxiActiveAtDecision: taxi.active } });
      }
      const moved = await tx.order.updateMany({
        where: { id: order.id, status: status as OrderStatus },
        data: staff
          ? { status: 'CANCELLED', cancelledAt: now, cancelledBy: input.actorTelegramId, cancelReason: `RESTAURANT_${input.reasonCode}` }
          : { status: 'CANCELLATION_REQUESTED' },
      });
      if (moved.count !== 1) throw new Error('HOLAT_ORALIQDA_OZGARDI');
      await tx.orderEvent.create({ data: {
        orderId: order.id, actorTelegramId: input.actorTelegramId, actorType: who,
        action: staff ? 'CANCEL_PAID' : 'CANCEL_REQUESTED', fromStatus: status as OrderStatus,
        toStatus: staff ? 'CANCELLED' : 'CANCELLATION_REQUESTED', details: { refundNumber: refund.number, reasonCode: input.reasonCode },
      } });
      await refundEvent(tx, refund.id, input.actorTelegramId, who, staff ? 'CREATED_APPROVED' : 'REQUESTED', null,
        refund.status, { reasonCode: input.reasonCode, paidTiyin: backTiyin.toString(), orderStatusBefore: status, taxiActive });
      return { result: staff ? 'APPROVED' : 'REQUESTED', refundId: refund.id, number: refund.number };
    });
  } catch (err) {
    // A concurrent identical request lost to the partial unique index.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const open = await db.refundRequest.findFirst({ where: { orderId: input.orderId, ...WHOLE_REFUND, status: { in: ['REQUESTED', 'APPROVED', 'SENT', 'DISPUTED'] } }, select: { number: true } });
      if (open) return { result: 'ALREADY_REQUESTED', number: open.number };
    }
    if (err instanceof Error && err.message === 'HOLAT_ORALIQDA_OZGARDI') return { result: 'NOT_ALLOWED', status: 'CHANGED' };
    throw err;
  }
}

// ---------------------------------------------------------------- cash order cancelled by the restaurant (no money moved: no refund)
export type CancelCashResult = { result: 'CANCELLED'; taxiActive: boolean } | { result: 'NOT_FOUND' } | { result: 'NOT_ALLOWED'; status: string };

/** The restaurant cancels an order it accepted as cash. The customer has paid nothing yet, so there is no refund request: the order and its
 *  cash payment are cancelled together, scheduled taxi requests are cancelled and an already-sent one is only flagged (as for a paid order).
 *  Not possible once the food is READY (same rule as a paid order). */
export async function cancelCashOrder(input: { restaurantId: string; actorLabel: string; orderId: string; reasonCode: string; note?: string; onBehalf?: { id: string; type: 'CUSTOMER' | 'ADMIN' } }): Promise<CancelCashResult> {
  if (!(RESTAURANT_REASONS as readonly string[]).includes(input.reasonCode)) throw new Error('SABAB_NOTOGRI');
  const note = input.note?.trim().slice(0, 300) || undefined;
  return db.$transaction(async (tx): Promise<CancelCashResult> => {
    const now = new Date();
    const status = await lockOrder(tx, input.orderId);
    if (status === null) return { result: 'NOT_FOUND' };
    const order = await tx.order.findFirst({ where: { id: input.orderId, createdViaBot: true, restaurantId: input.restaurantId }, include: { payment: true } });
    if (!order) return { result: 'NOT_FOUND' };
    const pay = order.payment;
    if (!pay || pay.method !== 'CASH' || pay.status !== CASH_ACCEPTED || !['PAYMENT_CONFIRMED', 'PREPARING'].includes(status)) return { result: 'NOT_ALLOWED', status };
    if (!(await closeShortageForCancel(tx, order.id, { customer: !!input.onBehalf, label: input.actorLabel }, now))) return { result: 'NOT_ALLOWED', status };
    const moved = await tx.payment.updateMany({ where: { id: pay.id, status: CASH_ACCEPTED, method: 'CASH' }, data: { status: 'CANCELLED' } });
    if (moved.count !== 1) return { result: 'NOT_ALLOWED', status };
    const taxi = await neutralizeTaxi(tx, order.id);
    const updated = await tx.order.updateMany({
      where: { id: order.id, status: status as OrderStatus },
      data: { status: 'CANCELLED', cancelledAt: now, cancelledBy: input.actorLabel, cancelReason: `RESTAURANT_${input.reasonCode}` },
    });
    if (updated.count !== 1) throw new Error('HOLAT_ORALIQDA_OZGARDI');
    await tx.paymentEvent.create({ data: { paymentId: pay.id, action: 'CANCELLED', fromStatus: CASH_ACCEPTED, toStatus: 'CANCELLED', actorType: input.onBehalf?.type ?? 'RESTAURANT_STAFF', actorId: input.actorLabel, details: { reasonCode: input.reasonCode } } });
    await tx.orderEvent.create({ data: {
      orderId: order.id, actorTelegramId: input.actorLabel, actorType: input.onBehalf?.type ?? 'RESTAURANT_STAFF', action: 'CANCEL_CASH', fromStatus: status as OrderStatus, toStatus: 'CANCELLED',
      details: { reasonCode: input.reasonCode, ...(note ? { note } : {}), taxiActive: taxi.active, cancelledScheduledTaxi: taxi.cancelledScheduled },
    } });
    return { result: 'CANCELLED', taxiActive: taxi.active };
  }).catch(err => {
    if (err instanceof Error && err.message === 'HOLAT_ORALIQDA_OZGARDI') return { result: 'NOT_ALLOWED' as const, status: 'CHANGED' };
    throw err;
  });
}

// ---------------------------------------------------------------- restaurant decision / sending
export type StepResult<T = object> = ({ result: 'DONE' } & T) | { result: 'NOT_FOUND' } | { result: 'STALE'; status: string };

async function staffRefund(tx: Tx, actor: string, refundId: string, restaurantId?: string) {
  const refund = await tx.refundRequest.findFirst({
    where: { id: refundId, order: { createdViaBot: true, restaurant: restaurantId ? { id: restaurantId } : { staffTelegramUserId: actor } } },
  });
  if (!refund) throw new Error('RUXSAT_YOQ');
  return refund;
}

/** Restaurant decides a customer's request. Approval cancels the order and (when still only scheduled) its taxi
 *  request in the same transaction; rejection puts the order back exactly where it was. */
export async function decideRefund(input: {
  actorTelegramId: string; refundId: string; decision: 'APPROVE' | 'REJECT'; amountTiyin?: bigint; rejectReason?: string; restaurantId?: string;
}): Promise<StepResult> {
  if (input.decision === 'REJECT' && !REJECT_REASONS.some(r => r === input.rejectReason)) throw new Error('RAD_SABABI_NOTOGRI');
  return db.$transaction(async (tx): Promise<StepResult> => {
    const now = new Date();
    const refund = await staffRefund(tx, input.actorTelegramId, input.refundId, input.restaurantId);
    await lockOrder(tx, refund.orderId);
    const to: RefundStatus = input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    if (!canRefundTransition('REQUESTED', to, 'RESTAURANT_STAFF')) throw new Error('NOTOGRI_OTISH');
    const amount = input.decision === 'APPROVE' ? resolveRefundAmount(refund.paidAmountTiyin, input.amountTiyin) : null;
    const claimed = await tx.refundRequest.updateMany({
      where: { id: refund.id, status: 'REQUESTED' },
      data: { status: to, decidedBy: input.actorTelegramId, decidedAt: now,
        ...(amount !== null ? { approvedAmountTiyin: amount } : { rejectReason: input.rejectReason }) },
    });
    if (claimed.count !== 1) {
      const cur = await tx.refundRequest.findUniqueOrThrow({ where: { id: refund.id }, select: { status: true } });
      await refundEvent(tx, refund.id, input.actorTelegramId, 'RESTAURANT_STAFF', 'DECISION_REJECTED', cur.status, cur.status, { attempted: to });
      return { result: 'STALE', status: cur.status };
    }
    let taxiActive = false;
    if (to === 'APPROVED') {
      const moved = await tx.order.updateMany({ where: { id: refund.orderId, status: 'CANCELLATION_REQUESTED' },
        data: { status: 'CANCELLED', cancelledAt: now, cancelledBy: input.actorTelegramId, cancelReason: 'REFUND_APPROVED' } });
      if (moved.count !== 1) throw new Error('HOLAT_ORALIQDA_OZGARDI');
      const taxi = await neutralizeTaxi(tx, refund.orderId);
      taxiActive = taxi.active;
      await tx.refundRequest.update({ where: { id: refund.id }, data: { taxiActiveAtDecision: taxi.active } });
    } else {
      const moved = await tx.order.updateMany({ where: { id: refund.orderId, status: 'CANCELLATION_REQUESTED' },
        data: { status: refund.orderStatusBefore as OrderStatus } });
      if (moved.count !== 1) throw new Error('HOLAT_ORALIQDA_OZGARDI');
    }
    await tx.orderEvent.create({ data: {
      orderId: refund.orderId, actorTelegramId: input.actorTelegramId, actorType: 'RESTAURANT_STAFF',
      action: to === 'APPROVED' ? 'CANCEL_APPROVED' : 'CANCEL_REJECTED', fromStatus: 'CANCELLATION_REQUESTED',
      toStatus: to === 'APPROVED' ? 'CANCELLED' : (refund.orderStatusBefore as OrderStatus), details: { refundId: refund.id, taxiActive },
    } });
    await refundEvent(tx, refund.id, input.actorTelegramId, 'RESTAURANT_STAFF', to === 'APPROVED' ? 'APPROVED' : 'REJECTED', 'REQUESTED', to,
      to === 'APPROVED' ? { approvedTiyin: amount!.toString(), taxiActive } : { reason: input.rejectReason! });
    return { result: 'DONE' };
  });
}

/** The restaurant says it sent the money and MUST attach ONE photo of the bank receipt (stored by the caller, see receipts.ts). This is a claim, not a
 *  settlement: it moves the request to SENT only, and the restaurant can never move it to CONFIRMED itself. The same image can never prove two refunds
 *  (unique SHA-256); after a dispute the restaurant must attach a different receipt. The typed bank reference of older rows is kept, never asked again. */
export async function markRefundSent(input: {
  actorTelegramId: string; refundId: string; receipt: StoredReceipt; sentAmountTiyin?: bigint; restaurantId?: string;
}): Promise<StepResult> {
  try {
    return await db.$transaction(async (tx): Promise<StepResult> => {
      const refund = await staffRefund(tx, input.actorTelegramId, input.refundId, input.restaurantId);
      // The money sits on the platform's card: only the administrator can send it back (adminMarkRefundSent).
      const held = await tx.payment.findUnique({ where: { id: refund.paymentId }, select: { method: true, card: { select: { restaurantId: true } } } });
      if (isPlatformHeld(held)) throw new Error('POOL_ADMIN_QAYTARADI');
      if (!canRefundTransition(refund.status as RefundStatus, 'SENT', 'RESTAURANT_STAFF')) {
        await refundEvent(tx, refund.id, input.actorTelegramId, 'RESTAURANT_STAFF', 'SEND_REJECTED', refund.status, refund.status);
        return { result: 'STALE', status: refund.status };
      }
      if (input.sentAmountTiyin !== undefined && input.sentAmountTiyin !== refund.approvedAmountTiyin) throw new Error('REFUND_SUMMASI_MOS_EMAS');
      if (refund.receiptSha256 === input.receipt.sha256) throw new Error('CHEK_RASMI_TAKROR');
      const claimed = await tx.refundRequest.updateMany({
        where: { id: refund.id, status: refund.status },
        data: { status: 'SENT', sentBy: input.actorTelegramId, sentAt: new Date(),
          receiptKey: input.receipt.key, receiptMime: input.receipt.mime, receiptBytes: input.receipt.bytes, receiptSha256: input.receipt.sha256,
          customerSentNotifiedAt: null, disputeNotifiedAt: null, disputedAt: null },
      });
      if (claimed.count !== 1) return { result: 'STALE', status: 'CHANGED' };
      await refundEvent(tx, refund.id, input.actorTelegramId, 'RESTAURANT_STAFF', 'SENT', refund.status, 'SENT',
        { receiptSha256: input.receipt.sha256, receiptBytes: input.receipt.bytes, receiptMime: input.receipt.mime, previousReceiptSha256: refund.receiptSha256 });
      return { result: 'DONE' };
    });
  } catch (err) {
    // The same image already proves another refund (partial unique index on receiptSha256).
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new Error('CHEK_RASMI_TAKROR');
    throw err;
  }
}

/**
 * The administrator refunded the customer and types the bank reference of that transfer (it is the proof the database requires for SENT). Same states
 * as the restaurant's old send: APPROVED, or DISPUTED (sent again after the customer said it never arrived). A reference can prove only one refund.
 * The customer is then asked to confirm, exactly as before.
 * Owner decision 2026-11-22: the administrator sends EVERY refund, also when the customer had paid onto the restaurant's own card (the event records
 * restaurantHeld: true, so that amount can be held back from the restaurant). NOT_POOL is kept in the type for older callers and is no longer returned.
 */
export async function adminMarkRefundSent(input: { adminTelegramId: string; refundId: string; bankReference: string }): Promise<StepResult<{ amountTiyin: bigint }> | { result: 'NOT_POOL' } | { result: 'REFERENCE_USED' }> {
  if (!isSupportAdmin(input.adminTelegramId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const reference = validateBankReference(input.bankReference);
  return db.$transaction(async tx => {
      const refund = await tx.refundRequest.findUnique({ where: { id: input.refundId }, include: { payment: { select: { method: true, card: { select: { restaurantId: true } } } } } });
      if (!refund) return { result: 'NOT_FOUND' } as const;
      const byPlatform = isPlatformHeld(refund.payment);
      if (!canRefundTransition(refund.status as RefundStatus, 'SENT', 'ADMIN')) {
        await refundEvent(tx, refund.id, input.adminTelegramId, 'ADMIN', 'SEND_REJECTED', refund.status, refund.status);
        return { result: 'STALE', status: refund.status } as const;
      }
      if (await tx.refundRequest.findFirst({ where: { id: { not: refund.id }, bankReference: { equals: reference, mode: 'insensitive' } }, select: { id: true } })) return { result: 'REFERENCE_USED' } as const;
      const claimed = await tx.refundRequest.updateMany({
        where: { id: refund.id, status: refund.status },
        data: { status: 'SENT', sentBy: `admin:${input.adminTelegramId}`, sentAt: new Date(), bankReference: reference, customerSentNotifiedAt: null, disputeNotifiedAt: null, disputedAt: null },
      });
      if (claimed.count !== 1) return { result: 'STALE', status: 'CHANGED' } as const;
      await refundEvent(tx, refund.id, input.adminTelegramId, 'ADMIN', 'SENT', refund.status, 'SENT', { bankReference: reference, byPlatform, restaurantHeld: !byPlatform });
      return { result: 'DONE', amountTiyin: refund.approvedAmountTiyin! } as const;
  });
}

// ---------------------------------------------------------------- attestation: customer or DS admin
async function attest(tx: Tx, refundId: string, to: 'CONFIRMED' | 'DISPUTED', actor: { id: string; type: 'CUSTOMER' | 'ADMIN' }, note?: string): Promise<StepResult> {
  const refund = await tx.refundRequest.findUniqueOrThrow({ where: { id: refundId } });
  if (!canRefundTransition(refund.status as RefundStatus, to, actor.type as RefundActor)) {
    await refundEvent(tx, refund.id, actor.id, actor.type, 'ATTEST_REJECTED', refund.status, refund.status, { attempted: to });
    return { result: 'STALE', status: refund.status };
  }
  const now = new Date();
  const claimed = await tx.refundRequest.updateMany({
    where: { id: refund.id, status: refund.status },
    data: to === 'CONFIRMED'
      ? { status: 'CONFIRMED', confirmedBy: actor.id, confirmedByType: actor.type, confirmedAt: now, confirmNote: note ?? null }
      : { status: 'DISPUTED', disputedAt: now },
  });
  if (claimed.count !== 1) return { result: 'STALE', status: 'CHANGED' };
  await refundEvent(tx, refund.id, actor.id, actor.type, to, refund.status, to, note ? { note } : undefined);
  return { result: 'DONE' };
}

/** The customer says "received" or "not received". Only the owner of the order (by Telegram id) can answer. */
export async function customerAnswerRefund(input: { telegramUserId: string; refundId: string; received: boolean }): Promise<StepResult> {
  return db.$transaction(async tx => {
    const own = await tx.refundRequest.findFirst({ where: { id: input.refundId, order: { customer: { telegramUserId: input.telegramUserId } } }, select: { id: true } });
    if (!own) return { result: 'NOT_FOUND' } as const;
    return attest(tx, own.id, input.received ? 'CONFIRMED' : 'DISPUTED', { id: input.telegramUserId, type: 'CUSTOMER' });
  });
}

/** A DS admin (support admin ids) can confirm after checking independently; a typed note of at least 10 characters is
 *  mandatory and stored. This is an attestation, not bank verification. */
export async function adminConfirmRefund(input: { adminTelegramId: string; refundId: string; note: string }): Promise<StepResult> {
  if (!isSupportAdmin(input.adminTelegramId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const note = validateAdminNote(input.note);
  return db.$transaction(async tx => {
    if (!await tx.refundRequest.findUnique({ where: { id: input.refundId }, select: { id: true } })) return { result: 'NOT_FOUND' } as const;
    return attest(tx, input.refundId, 'CONFIRMED', { id: input.adminTelegramId, type: 'ADMIN' }, note);
  });
}
