import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { customerWhere, type CustomerOwner } from '../../lib/customer-owner.js';
import { db } from '../../lib/db.js';
import type { PaymentEngineV3 } from '../payment/engine.js';
import { cashAcceptWindowMs, loadCashMaxOrderSom } from '../payment/method.js';
import { usableCardCount } from '../payment/pool.js';
import { CASH_ACCEPTED, CASH_PENDING, isPaymentCleared } from '../payment/status.js';
import { realPaymentsGateActive, realPaymentsOpen } from '../platform/settings.js';
import { loadFeeConfig } from '../pricing/config.js';
import { unitPrice } from '../pricing/fee.js';
import { packagingSizes } from '../orders/service.js';
import { cancelCashOrder, requestCancellation } from '../refunds/service.js';
import { autoActorOfSource, autoConfirmEnabledForSource } from '../restaurant/auto-policy.js';
import { rejectCashOrder } from '../restaurant/cash.js';
import { saleClock, saleState } from '../restaurant-catalog/sale-hours.js';
import { setAvailability, setSaleOverride } from '../restaurant-catalog/service.js';
import { planChange, type AddedDish, type ChangePlan, type OldLine, type PackPrice } from './plan.js';
import { OPEN_SHORTAGE_WHERE, effectiveTotalSom, shortageOpen, shortageSelect, shortageView, type MissingItem } from './state.js';

/**
 * "Bitta taom tugagan" (owner 2026-12-22, docs/PLAN_RESTAURANT_APP.md stage 7). The kitchen names the dishes of an open order that ran out, the customer
 * keeps the rest, takes something else or cancels. Nobody decides for the customer: without an answer in ANSWER_MINUTES an administrator calls.
 *  - card, cheaper: the difference becomes a PARTIAL refund the administrator sends (like every refund); Order.totalSom stays what was charged;
 *  - card, dearer: the difference is a payment of its own; the order changes only when that money is confirmed by the same rules as any payment;
 *  - cash: nothing was paid, the total and the lines are corrected.
 */
export const ANSWER_MINUTES = 10;
type Tx = Prisma.TransactionClient;

export class ShortageError extends Error {
  constructor(code: 'NOT_FOUND' | 'NOT_ALLOWED' | 'ALREADY_ASKED' | 'STALE' | 'NOTHING_LEFT' | 'BAD_LINE' | 'PROMO_ORDER' | 'DISH_UNAVAILABLE' | 'TOTAL_CHANGED' | 'EXTRA_NOT_ALLOWED' | 'TOO_LARGE',
    readonly statusCode: number, readonly details?: unknown) { super(code); }
}

const itemId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const askSchema = z.object({ itemIds: z.array(itemId).min(1).max(20), /** What happens to the dish in the menu. */ menu: z.enum(['TODAY', 'UNTIL_ON', 'NONE']).default('TODAY') }).strict();
const changeShape = {
  quantities: z.record(itemId, z.number().int().min(0).max(30)).default({}),
  add: z.array(z.object({ productId: itemId, quantity: z.number().int().min(1).max(30) }).strict()).max(20).default([]),
};
export const quoteSchema = z.object(changeShape).strict();
export const keepSchema = z.object({ ...changeShape, expectedTotalSom: z.number().int().min(0).max(100_000_000) }).strict();
export type ChangeInput = z.output<typeof quoteSchema>;

const orderSelect = {
  id: true, code: true, status: true, restaurantId: true, totalSom: true, baseTotalSom: true, serviceFeeSom: true, paymentIsTest: true, createdViaBot: true, isDemo: true,
  payment: { select: { id: true, method: true, status: true, amountTiyin: true, expiresAt: true } },
  items: {
    where: { supersededAt: null }, orderBy: { id: 'asc' as const },
    select: { id: true, productId: true, name: true, unitSom: true, baseUnitSom: true, quantity: true, product: { select: { isPackaging: true, packagingProductId: true } } },
  },
  shortages: { select: { id: true, status: true, missing: true, refundSom: true, extraSom: true, draft: true, answerBy: true, topUpPaymentId: true } },
} satisfies Prisma.OrderSelect;
type Row = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

const lock = (tx: Tx, orderId: string) => tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
const missingOf = (v: Prisma.JsonValue): MissingItem[] => v as unknown as MissingItem[];
const oldLines = (o: Row): OldLine[] => o.items.map(i => ({
  id: i.id, productId: i.productId, name: i.name, unitSom: i.unitSom, baseUnitSom: i.baseUnitSom, quantity: i.quantity,
  packaging: i.product?.isPackaging ?? false, packagingProductId: i.product?.packagingProductId ?? null,
}));

/** The order may be changed: the food is not ready yet and the money question is settled (paid, or cash the customer has not given yet). */
function changeable(o: { status: string; createdViaBot: boolean; isDemo: boolean; payment: { method: string; status: string } | null }): boolean {
  const pay = o.payment;
  if (!o.createdViaBot || o.isDemo || !pay) return false;
  if (o.status === 'PAYMENT_PENDING') return pay.method === 'CASH' && pay.status === CASH_PENDING;
  return (o.status === 'PAYMENT_CONFIRMED' || o.status === 'PREPARING') && isPaymentCleared(pay.status);
}
/** Whether the restaurant app offers "Bitta taom tugagan". */
export const canAskShortage = (o: { status: string; createdViaBot: boolean; isDemo: boolean; payment: { method: string; status: string } | null; refundOpen: boolean; shortages: Array<{ status: string }> }): boolean =>
  !o.refundOpen && !o.shortages.some(s => s.status === 'ASKED' || s.status === 'PAYING') && changeable(o);

const isCash = (o: Row): boolean => o.payment?.method === 'CASH';

const event = (tx: Tx, o: { id: string; status: Row['status'] }, actor: { id: string; type: 'CUSTOMER' | 'RESTAURANT_STAFF' | 'ADMIN' | 'SYSTEM' }, action: string, details: Prisma.InputJsonValue) =>
  tx.orderEvent.create({ data: { orderId: o.id, actorTelegramId: actor.id, actorType: actor.type, action, fromStatus: o.status, toStatus: o.status, details } });

// ------------------------------------------------------------------------------------------------ the restaurant

export async function askShortage(input: { restaurantId: string; sessionId: string; orderId: string } & z.output<typeof askSchema>, now = new Date()): Promise<{ id: string }> {
  const label = `restaurant-api:${input.restaurantId}`;
  const { id, products } = await db.$transaction(async tx => {
    await lock(tx, input.orderId);
    const o = await tx.order.findFirst({ where: { id: input.orderId, restaurantId: input.restaurantId }, select: orderSelect });
    if (!o) throw new ShortageError('NOT_FOUND', 404);
    if (await shortageOpen(tx, o.id)) throw new ShortageError('ALREADY_ASKED', 409);
    if (!changeable(o)) throw new ShortageError('NOT_ALLOWED', 409);
    if (o.payment!.expiresAt && isCash(o) && o.payment!.status === CASH_PENDING && o.payment!.expiresAt <= now) throw new ShortageError('NOT_ALLOWED', 409);
    const dishes = o.items.filter(i => !i.product?.isPackaging);
    const named = dishes.filter(i => input.itemIds.includes(i.id));
    if (named.length !== new Set(input.itemIds).size) throw new ShortageError('BAD_LINE', 400);
    // The same dish may stand on two lines (a 1+1 free unit): when it is gone, it is gone on both.
    const ids = new Set(named.map(i => i.productId).filter((x): x is string => x !== null));
    const gone = dishes.filter(i => named.includes(i) || (i.productId !== null && ids.has(i.productId)));
    const answerBy = new Date(now.getTime() + ANSWER_MINUTES * 60_000);
    const row = await tx.orderShortage.create({ data: {
      orderId: o.id, askedBy: label, askedAt: now, answerBy, oldTotalSom: effectiveTotalSom(o),
      missing: gone.map(i => ({ itemId: i.id, productId: i.productId, name: i.name, quantity: i.quantity })) as unknown as Prisma.InputJsonValue,
    } });
    // While the customer thinks, a cash order must not run out of its accept window, and a taxi must not be called for food that may change.
    if (o.payment!.status === CASH_PENDING) await tx.payment.updateMany({ where: { id: o.payment!.id, status: CASH_PENDING }, data: { expiresAt: new Date(answerBy.getTime() + cashAcceptWindowMs()) } });
    await tx.taxiDispatch.updateMany({ where: { orderId: o.id, status: 'SCHEDULED', dueAt: { lt: answerBy } }, data: { dueAt: answerBy } });
    await event(tx, o, { id: label, type: 'RESTAURANT_STAFF' }, 'SHORTAGE_ASKED', { missing: gone.map(i => `${i.quantity}x ${i.name}`), menu: input.menu });
    return { id: row.id, products: [...ids] };
  }).catch(err => {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ShortageError('ALREADY_ASKED', 409); // two phones at once
    throw err;
  });
  // The menu follows, but a refused menu change (the dish was archived, already off) never takes the question back.
  if (input.menu !== 'NONE') for (const p of products) {
    try {
      if (input.menu === 'TODAY') await setSaleOverride(input.restaurantId, input.sessionId, p, 'SOLD_OUT_TODAY', now);
      else await setAvailability(input.restaurantId, input.sessionId, p, false);
    } catch (err) { console.error('[SHORTAGE MENU]', err instanceof Error ? err.message : 'Unknown error'); }
  }
  return { id };
}

/** "Taom bor ekan": the kitchen takes the question back while nobody has answered. */
export async function withdrawShortage(input: { restaurantId: string; orderId: string }, now = new Date()): Promise<void> {
  await db.$transaction(async tx => {
    await lock(tx, input.orderId);
    const o = await tx.order.findFirst({ where: { id: input.orderId, restaurantId: input.restaurantId }, select: { id: true, status: true } });
    if (!o) throw new ShortageError('NOT_FOUND', 404);
    const label = `restaurant-api:${input.restaurantId}`;
    const { count } = await tx.orderShortage.updateMany({ where: { orderId: o.id, status: 'ASKED' }, data: { status: 'VOID', answeredBy: label, answeredAt: now } });
    if (count !== 1) throw new ShortageError('STALE', 409);
    await event(tx, o, { id: label, type: 'RESTAURANT_STAFF' }, 'SHORTAGE_WITHDRAWN', {});
  });
}

/** "Tushundim" on the customer's answer. */
export async function seeShortage(input: { restaurantId: string; orderId: string }, now = new Date()): Promise<void> {
  if (!(await db.order.count({ where: { id: input.orderId, restaurantId: input.restaurantId } }))) throw new ShortageError('NOT_FOUND', 404);
  await db.orderShortage.updateMany({ where: { orderId: input.orderId, order: { restaurantId: input.restaurantId }, restaurantSeenAt: null, status: { in: ['KEPT', 'CANCELLED'] } }, data: { restaurantSeenAt: now } });
}

/** What customers answered and nobody in the kitchen has confirmed yet: the app announces each once and shows it until "Tushundim". */
export async function unseenAnswers(restaurantId: string, now = new Date()) {
  const rows = await db.orderShortage.findMany({
    where: { status: { in: ['KEPT', 'CANCELLED'] }, restaurantSeenAt: null, answeredAt: { gte: new Date(now.getTime() - 12 * 3_600_000) }, order: { restaurantId } },
    orderBy: { answeredAt: 'asc' }, take: 20, select: { ...shortageSelect.select, order: { select: { id: true, code: true } } },
  });
  return rows.map(({ order, ...s }) => ({ orderId: order.id, orderCode: order.code, shortage: shortageView([s])! }));
}

// ------------------------------------------------------------------------------------------------ the customer

/** Who answers: the order's own customer, or an administrator who has them on the phone. */
export type Answerer = { kind: 'CUSTOMER'; owner: CustomerOwner; label: string } | { kind: 'ADMIN'; label: string };
const scope = (a: Answerer): Prisma.OrderWhereInput => (a.kind === 'CUSTOMER' ? { customer: customerWhere(a.owner) } : {});
const actorOf = (a: Answerer) => ({ id: a.label, type: a.kind }) as const;

async function openRow(tx: Tx | typeof db, orderId: string, a: Answerer): Promise<{ o: Row; s: Row['shortages'][number] }> {
  const o = await tx.order.findFirst({ where: { id: orderId, createdViaBot: true, ...scope(a) }, select: orderSelect });
  if (!o) throw new ShortageError('NOT_FOUND', 404);
  const s = o.shortages.find(x => x.status === 'ASKED' || x.status === 'PAYING');
  if (!s || !changeable(o)) throw new ShortageError('STALE', 409);
  return { o, s };
}

/** The dishes the customer wants instead, at today's menu prices with the order's own kind of platform fee; refused when one cannot be sold right now. */
async function loadAdded(tx: Tx, o: Row, add: ChangeInput['add'], now: Date): Promise<{ add: AddedDish[]; price: (base: number) => { unitSom: number; baseUnitSom: number | null } }> {
  const cfg = await loadFeeConfig(tx);
  const base = o.baseTotalSom ?? 0;
  // An order without a fee record (flat commission) keeps plain menu prices.
  const price = (som: number) => (o.serviceFeeSom === null ? { unitSom: som, baseUnitSom: null } : { unitSom: unitPrice(som, base, cfg), baseUnitSom: som });
  if (!add.length) return { add: [], price };
  const wanted = new Map<string, number>();
  for (const a of add) wanted.set(a.productId, (wanted.get(a.productId) ?? 0) + a.quantity);
  const restaurant = await tx.restaurant.findUniqueOrThrow({ where: { id: o.restaurantId }, select: { workingHours: true, timezone: true } });
  const rows = await tx.product.findMany({ where: { id: { in: [...wanted.keys()] }, restaurantId: o.restaurantId, isAvailable: true, archivedAt: null, isPackaging: false } });
  const onSale = new Map(rows.filter(p => saleState(p, saleClock(restaurant, now)).onSale).map(p => [p.id, p]));
  const off = [...wanted.keys()].filter(id => !onSale.has(id));
  if (off.length) throw new ShortageError('DISH_UNAVAILABLE', 409, { productIds: off });
  return { price, add: [...wanted].map(([id, quantity]) => {
    const p = onSale.get(id)!;
    return { productId: id, name: p.name, quantity, packagingProductId: p.packagingProductId, ...price(p.priceSom) };
  }) };
}

async function buildPlan(tx: Tx, o: Row, s: Row['shortages'][number], change: ChangeInput, now: Date): Promise<ChangePlan> {
  const lines = oldLines(o);
  const { add, price } = await loadAdded(tx, o, change.add, now);
  const bases = [...new Set([...lines, ...add].map(l => l.packagingProductId).filter((x): x is string => x !== null))];
  const packRows = bases.length ? await tx.product.findMany({ where: { restaurantId: o.restaurantId, isPackaging: true, archivedAt: null, isAvailable: true, OR: [{ id: { in: bases } }, { packagingBaseId: { in: bases } }] } }) : [];
  const packs = new Map<string, PackPrice>(packRows.map(p => [p.id, { name: p.name, ...price(p.priceSom) }]));
  const r = planChange({ totalSom: effectiveTotalSom(o), lines, missingIds: missingOf(s.missing).map(m => m.itemId), quantities: change.quantities, add, sizes: packagingSizes(bases, packRows), packs });
  if (!r.ok) throw new ShortageError(r.error, 409);
  if (r.plan.diffSom > 0 && isCash(o) && r.plan.newTotalSom > (await loadCashMaxOrderSom(tx))) throw new ShortageError('TOO_LARGE', 409);
  // The restaurant checks this order's money by hand on its own card: a second small transfer there would be nobody's to recognise.
  if (r.plan.diffSom > 0 && o.payment!.method === 'CARD_MANUAL') throw new ShortageError('EXTRA_NOT_ALLOWED', 409);
  return r.plan;
}

/** What a change would cost, without changing anything. */
export async function quoteChange(orderId: string, a: Answerer, change: ChangeInput, now = new Date()): Promise<{ oldTotalSom: number; newTotalSom: number; diffSom: number; cash: boolean; lines: Array<{ name: string; quantity: number; unitSom: number }> }> {
  return db.$transaction(async tx => {
    const { o, s } = await openRow(tx, orderId, a);
    const p = await buildPlan(tx, o, s, change, now);
    const lines = [...o.items.filter(i => !p.removeIds.includes(i.id)), ...p.create].map(l => ({ name: l.name, quantity: l.quantity, unitSom: l.unitSom }));
    return { oldTotalSom: p.oldTotalSom, newTotalSom: p.newTotalSom, diffSom: p.diffSom, cash: isCash(o), lines };
  });
}

/** Writes the changed order. The order row is locked and the shortage is still open (checked by the guarded update). */
async function applyPlan(tx: Tx, o: Row, s: { id: string; status: string }, p: ChangePlan, by: { id: string; type: 'CUSTOMER' | 'ADMIN' | 'SYSTEM' }, now: Date): Promise<void> {
  const cash = isCash(o);
  const { count } = await tx.orderItem.updateMany({ where: { id: { in: p.removeIds }, orderId: o.id, supersededAt: null }, data: { supersededAt: now } });
  if (count !== p.removeIds.length) throw new ShortageError('STALE', 409);
  for (const l of p.create) await tx.orderItem.create({ data: { orderId: o.id, productId: l.productId, name: l.name, unitSom: l.unitSom, baseUnitSom: l.baseUnitSom, quantity: l.quantity, subtotalSom: l.unitSom * l.quantity } });
  const refundSom = !cash && p.diffSom < 0 ? -p.diffSom : 0;
  const extraSom = !cash && p.diffSom > 0 ? p.diffSom : 0;
  let refundRequestId: string | null = null;
  if (cash && p.diffSom !== 0) {
    const fee = o.serviceFeeSom === null ? {} : { serviceFeeSom: o.serviceFeeSom + p.feeDeltaSom, baseTotalSom: (o.baseTotalSom ?? 0) + p.diffSom - p.feeDeltaSom };
    await tx.order.update({ where: { id: o.id }, data: { totalSom: o.totalSom + p.diffSom, ...fee } });
    const paid = await tx.payment.updateMany({ where: { id: o.payment!.id, method: 'CASH', status: { in: [CASH_PENDING, CASH_ACCEPTED] } }, data: { amountTiyin: { increment: BigInt(p.diffSom) * 100n } } });
    if (paid.count !== 1) throw new ShortageError('STALE', 409);
    await tx.paymentEvent.create({ data: { paymentId: o.payment!.id, action: 'AMOUNT_CHANGED', fromStatus: o.payment!.status, toStatus: o.payment!.status, actorType: by.type, actorId: by.id, details: { reason: 'SHORTAGE', fromSom: o.totalSom, toSom: o.totalSom + p.diffSom } } });
    // A DS courier who already took the order collects the new amount.
    await tx.courierDelivery.updateMany({ where: { orderId: o.id, status: { in: ['SEARCHING', 'OFFERED', 'ASSIGNED'] }, foodCashSom: { gt: 0 } }, data: { foodCashSom: o.totalSom + p.diffSom } });
  }
  if (cash && o.payment!.status === CASH_PENDING) await tx.payment.updateMany({ where: { id: o.payment!.id, status: CASH_PENDING }, data: { expiresAt: new Date(now.getTime() + cashAcceptWindowMs()) } });
  if (refundSom > 0) {
    // The kitchen said the dish is gone, so there is nothing for it to approve: the refund is ready for the administrator to send.
    const refund = await tx.refundRequest.create({ data: {
      orderId: o.id, paymentId: o.payment!.id, kind: 'PARTIAL', status: 'APPROVED', reasonCode: 'OUT_OF_STOCK', paidAmountTiyin: o.payment!.amountTiyin, approvedAmountTiyin: BigInt(refundSom) * 100n,
      orderStatusBefore: o.status, paymentStatusAtRequest: o.payment!.status, requestedBy: by.id, requestedByType: by.type, decidedBy: `restaurant-api:${o.restaurantId}`, decidedAt: now,
    } });
    await tx.refundEvent.create({ data: { refundId: refund.id, actorId: by.id, actorType: by.type, action: 'CREATED_APPROVED', fromStatus: null, toStatus: 'APPROVED', details: { partial: true, shortageId: s.id, approvedTiyin: refund.approvedAmountTiyin!.toString() } } });
    refundRequestId = refund.id;
  }
  const done = await tx.orderShortage.updateMany({
    where: { id: s.id, status: s.status },
    data: { status: 'KEPT', answeredBy: by.id, answeredAt: now, newTotalSom: p.newTotalSom, refundSom, extraSom, feeDeltaSom: cash ? 0 : p.feeDeltaSom, refundRequestId, draft: p as unknown as Prisma.InputJsonValue },
  });
  if (done.count !== 1) throw new ShortageError('STALE', 409);
  await event(tx, o, by, 'SHORTAGE_KEPT', { oldTotalSom: p.oldTotalSom, newTotalSom: p.newTotalSom, refundSom, extraSom, added: p.added.map(x => `${x.quantity}x ${x.name}`) });
}

export type KeepResult = { result: 'DONE' } | { result: 'PAY'; extraSom: number };

/** The customer's new order. Cheaper or equal: done at once. Dearer on a card: the difference has to be paid first. Repeating an answered question is STALE. */
export async function keepRest(engine: PaymentEngineV3, orderId: string, a: Answerer, input: z.output<typeof keepSchema>, now = new Date()): Promise<KeepResult> {
  const first = await db.$transaction(async (tx): Promise<{ done: true } | { done: false; diffSom: number; restaurantId: string; isTest: boolean }> => {
    await lock(tx, orderId);
    const { o, s } = await openRow(tx, orderId, a);
    if (s.status !== 'ASKED') throw new ShortageError('STALE', 409);
    const p = await buildPlan(tx, o, s, input, now);
    if (p.newTotalSom !== input.expectedTotalSom) throw new ShortageError('TOTAL_CHANGED', 409, { newTotalSom: p.newTotalSom });
    if (p.diffSom > 0 && !isCash(o)) {
      if (a.kind === 'ADMIN') throw new ShortageError('EXTRA_NOT_ALLOWED', 409); // only the customer can pay
      return { done: false, diffSom: p.diffSom, restaurantId: o.restaurantId, isTest: o.paymentIsTest };
    }
    await applyPlan(tx, o, s, p, actorOf(a), now);
    return { done: true };
  });
  if (first.done) return { result: 'DONE' };
  // The payment lock comes before the order's row lock everywhere (matching holds it while it moves orders), so this is a second transaction that checks again.
  await engine.createReservationCheckout({ restaurantId: first.restaurantId, depositSom: first.diffSom, isTest: first.isTest, kind: 'ORDER_EXTRA' }, async (tx, payment) => {
    await lock(tx, orderId);
    const { o, s } = await openRow(tx, orderId, a);
    if (s.status !== 'ASKED') throw new ShortageError('STALE', 409);
    const p = await buildPlan(tx, o, s, input, now);
    if (p.newTotalSom !== input.expectedTotalSom || p.diffSom !== first.diffSom) throw new ShortageError('TOTAL_CHANGED', 409, { newTotalSom: p.newTotalSom });
    if (!o.paymentIsTest) {
      if (realPaymentsGateActive() && !(await realPaymentsOpen(tx))) throw new ShortageError('EXTRA_NOT_ALLOWED', 409);
      if ((await usableCardCount(tx, o.restaurantId, p.diffSom)) === 0) throw new ShortageError('EXTRA_NOT_ALLOWED', 409);
    }
    const { count } = await tx.orderShortage.updateMany({ where: { id: s.id, status: 'ASKED' }, data: { status: 'PAYING', topUpPaymentId: payment.id, draft: p as unknown as Prisma.InputJsonValue, newTotalSom: p.newTotalSom } });
    if (count !== 1) throw new ShortageError('STALE', 409);
    await event(tx, o, actorOf(a), 'SHORTAGE_PAYING', { extraSom: p.diffSom, newTotalSom: p.newTotalSom, paymentNumber: payment.number });
    return { id: s.id };
  });
  return { result: 'PAY', extraSom: first.diffSom };
}

const reopened = (now: Date) => ({ status: 'ASKED', topUpPaymentId: null, draft: Prisma.DbNull, newTotalSom: null, answerBy: new Date(now.getTime() + ANSWER_MINUTES * 60_000) });

/** "Ortga" on the payment screen: the unpaid difference is dropped and the customer chooses again. Money that was already matched is never dropped. */
export async function leaveTopUp(engine: PaymentEngineV3, orderId: string, a: Answerer, now = new Date()): Promise<void> {
  await engine.runLocked(async tx => {
    await lock(tx, orderId);
    const { o, s } = await openRow(tx, orderId, a);
    if (s.status !== 'PAYING') return; // it was dropped (or ran out) already
    if (!(await engine.cancelOpenPayment(tx, { paymentId: s.topUpPaymentId! }, now, { type: a.kind, id: a.label })).cancelled) throw new ShortageError('STALE', 409);
    await tx.orderShortage.updateMany({ where: { id: s.id, status: 'PAYING' }, data: reopened(now) });
    await event(tx, o, actorOf(a), 'SHORTAGE_PAYMENT_DROPPED', { paymentId: s.topUpPaymentId });
  });
}

/** The customer does not want the rest. The kitchen asked "change or cancel", so nobody has to approve it: a paid order becomes a refund to send at once. */
export async function cancelForShortage(orderId: string, a: Answerer): Promise<void> {
  const { o, s } = await openRow(db, orderId, a);
  if (s.status !== 'ASKED') throw new ShortageError('STALE', 409);
  const asCustomer = { id: a.label, type: a.kind } as const;
  let ok: boolean;
  if (o.status === 'PAYMENT_PENDING') ok = (await rejectCashOrder({ actorRestaurantId: o.restaurantId, orderId, reason: 'UNAVAILABLE', onBehalf: asCustomer })).result === 'DONE';
  else if (isCash(o)) ok = (await cancelCashOrder({ restaurantId: o.restaurantId, actorLabel: a.label, orderId, reasonCode: 'OUT_OF_STOCK', onBehalf: asCustomer })).result === 'CANCELLED';
  else ok = (await requestCancellation({ actorType: 'RESTAURANT_STAFF', actorTelegramId: a.label, restaurantId: o.restaurantId, orderId, reasonCode: 'OUT_OF_STOCK', onBehalf: asCustomer })).result === 'APPROVED';
  if (!ok) throw new ShortageError('STALE', 409);
}

// ------------------------------------------------------------------------------------------------ the worker

const DEAD_PAYMENT = ['EXPIRED', 'QUEUE_EXPIRED', 'CANCELLED'];

/** One matched extra payment: the same checks as an order's own payment (exact amount, trusted signal, the automatic actor of that signal), then the order changes. */
async function settleTopUp(id: string, now: Date, adminLabel?: string): Promise<'DONE' | 'LEFT'> {
  return db.$transaction(async tx => {
    const head = await tx.orderShortage.findUnique({ where: { id }, select: { orderId: true } });
    if (!head) return 'LEFT';
    await lock(tx, head.orderId);
    const s = await tx.orderShortage.findUniqueOrThrow({ where: { id }, include: { topUpPayment: true } });
    const o = await tx.order.findUniqueOrThrow({ where: { id: head.orderId }, select: orderSelect });
    const pay = s.topUpPayment;
    if (s.status !== 'PAYING' || !pay || !changeable(o)) return 'LEFT';
    const plan = s.draft as unknown as ChangePlan;
    if (DEAD_PAYMENT.includes(pay.status)) {
      await tx.orderShortage.updateMany({ where: { id, status: 'PAYING' }, data: reopened(now) });
      await event(tx, o, { id: 'system', type: 'SYSTEM' }, 'SHORTAGE_PAYMENT_DROPPED', { paymentId: pay.id, status: pay.status });
      return 'DONE';
    }
    if (pay.status !== 'MATCHED_UNVERIFIED' || pay.amountTiyin !== BigInt(plan.diffSom) * 100n) return 'LEFT';
    let actor = 'system:mock-auto';
    if (!pay.isTest) {
      const t = pay.matchedTransactionId ? await tx.incomingTransaction.findUnique({ where: { id: pay.matchedTransactionId } }) : null;
      if (!t || t.status !== 'MATCHED_UNVERIFIED' || t.matchedPaymentId !== pay.id || t.amountTiyin !== pay.amountTiyin || !t.trustedSender) return 'LEFT';
      if (adminLabel) actor = adminLabel; // automatic confirmation is switched off: an administrator looked at the bank and presses it; the evidence rules above stay
      else {
        const auto = autoActorOfSource(t.source);
        if (!auto || !autoConfirmEnabledForSource(t.source)) return 'LEFT';
        actor = `system:${auto}`;
      }
    }
    const verified = await tx.payment.updateMany({ where: { id: pay.id, status: 'MATCHED_UNVERIFIED' }, data: { status: 'CONFIRMED_MANUAL' } });
    if (verified.count !== 1) return 'LEFT';
    await tx.paymentEvent.create({ data: { paymentId: pay.id, action: 'CONFIRMED_MANUAL', fromStatus: 'MATCHED_UNVERIFIED', toStatus: 'CONFIRMED_MANUAL', actorType: actor === adminLabel ? 'ADMIN' : 'SYSTEM', actorId: actor, incomingTransactionId: pay.matchedTransactionId } });
    await applyPlan(tx, o, s, plan, { id: actor, type: actor === adminLabel ? 'ADMIN' : 'SYSTEM' }, now);
    return 'DONE';
  });
}

/** The administrator's three buttons on an order whose customer was asked: answer for the customer on the phone, or confirm the matched difference. */
export async function adminShortageAction(engine: PaymentEngineV3, orderId: string, action: 'SHORTAGE_KEEP' | 'SHORTAGE_CANCEL' | 'SHORTAGE_PAID', label: string, now = new Date()): Promise<void> {
  const who: Answerer = { kind: 'ADMIN', label };
  if (action === 'SHORTAGE_CANCEL') return cancelForShortage(orderId, who);
  if (action === 'SHORTAGE_KEEP') {
    const q = await quoteChange(orderId, who, { quantities: {}, add: [] }, now);
    await keepRest(engine, orderId, who, { quantities: {}, add: [], expectedTotalSom: q.newTotalSom }, now);
    return;
  }
  const s = await db.orderShortage.findFirst({ where: { orderId, status: 'PAYING', topUpPayment: { is: { status: 'MATCHED_UNVERIFIED' } } }, select: { id: true } });
  if (!s || (await settleTopUp(s.id, now, label)) !== 'DONE') throw new ShortageError('STALE', 409);
}

/** Restart-safe sweep: extra payments that arrived or ran out, and questions whose order went away in another way. Never throws for one bad row. */
export async function sweepShortages(now = new Date(), limit = 50): Promise<number> {
  await db.orderShortage.updateMany({
    where: { status: 'ASKED', order: { status: { notIn: ['PAYMENT_PENDING', 'PAYMENT_CONFIRMED', 'PREPARING'] } } }, data: { status: 'VOID', answeredBy: 'system', answeredAt: now },
  });
  const rows = await db.orderShortage.findMany({
    where: { status: 'PAYING', topUpPayment: { is: { status: { in: ['MATCHED_UNVERIFIED', ...DEAD_PAYMENT] } } } }, orderBy: { askedAt: 'asc' }, take: limit, select: { id: true },
  });
  let n = 0;
  for (const r of rows) {
    try { if ((await settleTopUp(r.id, now)) === 'DONE') n++; }
    catch (err) { console.error(`[SHORTAGE TOP-UP] ${r.id}:`, err instanceof Error ? err.message : 'Unknown error'); }
  }
  return n;
}

// ------------------------------------------------------------------------------------------------ views

export { OPEN_SHORTAGE_WHERE, shortageSelect, shortageView };
