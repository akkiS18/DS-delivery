import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { isSupportAdmin } from '../support/service.js';

/**
 * Money that came for an order whose payment window had already closed (order 37DNJ, 2026-12-15: paid in time, the bank message was 31 minutes
 * late). An administrator joins the two by hand. It only restores the ordinary "matched" state: the confirmation, the kitchen and the customer's
 * notices then go their usual way (takeStaffAction). Nothing here guesses: same card, exact amount, and a person presses the button.
 */

/** An older order is not cooked any more just because its money was found: that is a refund, not a revival. */
export const LINK_MAX_AGE_MS = 3 * 3_600_000;
/** Only money whose one fault is the time. A repeated message, an unverified sender or a second transfer never becomes a payment here. */
const LINKABLE_REASONS = ['DELAYED_NOTIFICATION', 'LATE_FOR_EXPIRED_PAYMENT', 'OPERATION_OUTSIDE_WINDOW', 'NO_ACTIVE_PAYMENT', 'PRIOR_SAME_CARD_AND_AMOUNT', 'PAYMENT_STATE_CHANGED'];

type Money = Prisma.IncomingTransactionGetPayload<object>;
type Reader = Prisma.TransactionClient | typeof db;

const linkable = (m: Money): boolean => m.status === 'REVIEW_REQUIRED' && m.handledAt === null && m.matchedPaymentId === null && m.trustedSender
  && (m.source === 'GMAIL' || m.source === 'HUMO_TG') && m.reason !== null && LINKABLE_REASONS.includes(m.reason);

/** Expired card orders this money could be for: shown the same card and the same amount, opened before the transfer was made. */
const candidateWhere = (m: Money, now: Date): Prisma.PaymentWhereInput => ({
  status: 'EXPIRED', method: 'CARD', isTest: false, matchedTransactionId: null, amountTiyin: m.amountTiyin,
  card: { is: { last4: m.cardLast4, isTest: false } },
  assignedAt: { gte: new Date(now.getTime() - LINK_MAX_AGE_MS), lt: new Date(m.occurredAt.getTime() + (m.minutePrecision ? 60_000 : 1)) },
  order: { is: { status: 'PAYMENT_EXPIRED', paymentIsTest: false, refundRequests: { none: {} } } },
});

export interface LinkCandidate {
  orderId: string; orderCode: string; restaurantName: string; createdAt: string; items: string; address: string;
  /** The same customer ordered again afterwards (not cancelled): he may no longer want this one. */
  laterOrderCode: string | null;
}

export async function linkCandidates(incomingId: string, now = new Date()): Promise<LinkCandidate[]> {
  const money = await db.incomingTransaction.findUnique({ where: { id: incomingId } });
  if (!money || !linkable(money)) return [];
  const rows = await db.payment.findMany({
    where: candidateWhere(money, now), orderBy: { number: 'desc' }, take: 5,
    select: { order: { select: {
      id: true, code: true, createdAt: true, addressText: true, customerId: true, restaurant: { select: { name: true } },
      items: { where: { supersededAt: null }, select: { name: true, quantity: true } },
    } } },
  });
  return Promise.all(rows.map(r => r.order!).map(async o => {
    const later = await db.order.findFirst({
      where: { customerId: o.customerId, createdAt: { gt: o.createdAt }, status: { notIn: ['PAYMENT_EXPIRED', 'CANCELLED', 'CUSTOMER_CANCELLED', 'RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED', 'FAILED'] } },
      orderBy: { createdAt: 'desc' }, select: { code: true },
    });
    return {
      orderId: o.id, orderCode: o.code, restaurantName: o.restaurant.name, createdAt: o.createdAt.toISOString(), address: o.addressText,
      items: o.items.map(i => (i.quantity > 1 ? `${i.name} × ${i.quantity}` : i.name)).join(', '), laterOrderCode: later?.code ?? null,
    };
  }));
}

export type LinkResult = { result: 'LINKED'; orderCode: string } | { result: 'ALREADY_HANDLED' | 'NOT_FOUND' | 'CHANGED' };

/** Under the engine's lock; every write is compare-and-set, so two administrators (or a double tap) restore the order once. */
export async function linkLatePayment(input: { incomingId: string; orderId: string; adminId: string }, now = new Date()): Promise<LinkResult> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  return db.$transaction(async (tx): Promise<LinkResult> => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7013, 3001)`;
    const money = await tx.incomingTransaction.findUnique({ where: { id: input.incomingId } });
    if (!money) return { result: 'NOT_FOUND' };
    if (!linkable(money)) return { result: 'ALREADY_HANDLED' };
    const payment = await findCandidate(tx, money, input.orderId, now);
    if (!payment) return { result: 'CHANGED' };

    const details = { reason: money.reason, via: 'admin-app', occurredAt: money.occurredAt.toISOString(), receivedAt: money.receivedAt.toISOString() };
    const paid = await tx.payment.updateMany({
      where: { id: payment.id, status: 'EXPIRED', matchedTransactionId: null }, data: { status: 'MATCHED_UNVERIFIED', matchedAt: now, matchedTransactionId: money.id },
    });
    const taken = await tx.incomingTransaction.updateMany({
      where: { id: money.id, status: 'REVIEW_REQUIRED', handledAt: null }, data: { status: 'MATCHED_UNVERIFIED', matchedPaymentId: payment.id },
    });
    const revived = await tx.order.updateMany({ where: { id: input.orderId, status: 'PAYMENT_EXPIRED' }, data: { status: 'PAYMENT_MATCHED_UNVERIFIED' } });
    if (paid.count !== 1 || taken.count !== 1 || revived.count !== 1) throw new Error('HOLAT_ORALIQDA_OZGARDI'); // rolls everything back
    await tx.paymentEvent.create({ data: {
      paymentId: payment.id, action: 'MATCHED_UNVERIFIED', fromStatus: 'EXPIRED', toStatus: 'MATCHED_UNVERIFIED', actorType: 'ADMIN', actorId: input.adminId,
      incomingTransactionId: money.id, details,
    } });
    await tx.orderEvent.create({ data: {
      orderId: input.orderId, actorTelegramId: input.adminId, actorType: 'ADMIN', action: 'LATE_PAYMENT_LINKED',
      fromStatus: 'PAYMENT_EXPIRED', toStatus: 'PAYMENT_MATCHED_UNVERIFIED', details,
    } });
    return { result: 'LINKED', orderCode: payment.order!.code };
  }, { maxWait: 20_000, timeout: 30_000 });
}

const findCandidate = (tx: Reader, money: Money, orderId: string, now: Date) =>
  tx.payment.findFirst({ where: { AND: [candidateWhere(money, now), { orderId }] }, select: { id: true, order: { select: { code: true } } } });
