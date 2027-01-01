import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { db } from '../../lib/db.js';
import { drivingMeters } from '../orders/driving.js';
import { quoteCheckout, type QuoteResponse } from '../orders/contract.js';
import { CheckoutError, orderOfCheckoutKey, placeOrder, type CustomLine, type PlaceOrderInput } from '../orders/service.js';
import type { PaymentEngineV3 } from '../payment/engine.js';
import { paymentMode } from '../payment/requisites.js';
import { weighedItemsOk } from '../pricing/weight.js';
import { acceptanceRequired } from '../restaurant/acceptance.js';
import { requireAdmin } from '../support/service.js';

/**
 * DS Admin "Yangi buyurtma" (plan D of docs/PLAN_ADMIN_CONTROL.md): the administrator puts an order together for a customer who phoned.
 *
 *  - Nothing here decides a price, a card or a status: the order is made by placeOrder with every check of a normal checkout. The administrator only adds
 *    hand-written lines, at the restaurant's price.
 *  - CARD: the order exists at once and waits for the customer's money exactly like any other one; the restaurant sees it when it is paid.
 *  - CASH: nobody pays first, so the customer must agree. Until then there is NO order, only a PreparedOrder; the restaurant sees nothing. The customer's
 *    "Tasdiqlayman" makes the order, with all prices read again: if the sum moved, it is refused instead of charging another one.
 *  - There is no "I already took the money": an administrator cannot mark anything as paid here.
 */
export const PREPARED_MINUTES = 30;
export const CUSTOM_MIN_SOM = 1000;
export const CUSTOM_MAX_SOM = 5_000_000;
export const MAX_LINES = 30;

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const point = { lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional() };
const pointWhole = (x: { lat?: number | undefined; lng?: number | undefined }): boolean => (x.lat === undefined) === (x.lng === undefined);
const basket = {
  restaurantId: id,
  items: z.array(z.object({ productId: id, quantity: z.number().int().min(1).max(30), grams: z.number().int().min(10).max(10_000).optional() }).strict()).max(20).refine(weighedItemsOk, { message: 'items' }),
  custom: z.array(z.object({ name: z.string().trim().min(2).max(80), priceSom: z.number().int().min(CUSTOM_MIN_SOM).max(CUSTOM_MAX_SOM), quantity: z.number().int().min(1).max(30) }).strict()).max(20).default([]),
};
const lineCount = (x: { items: unknown[]; custom: unknown[] }): boolean => x.items.length + x.custom.length >= 1 && x.items.length + x.custom.length <= MAX_LINES;
export const quoteSchema = z.object({ ...basket, ...point }).strict().refine(pointWhole, { message: 'lat/lng together' }).refine(lineCount, { message: 'lines' });
export const createSchema = z.object({
  ...basket,
  customerId: id,
  /** Made by the app for this form: a retry of a lost answer finds the same order. */
  checkoutKey: z.string().uuid(),
  delivery: z.enum(['COURIER', 'TAXI', 'WALK_OK', 'PICKUP']),
  address: z.object({ text: z.string().trim().min(3).max(500), ...point }).strict().refine(pointWhole, { message: 'lat/lng together' }).optional(),
  /** Only for a customer whose profile has no number yet. */
  phone: z.string().trim().regex(/^\+998\d{9}$/).optional(),
  paymentMethod: z.enum(['CARD', 'CASH']),
  expectedTotalSom: z.number().int().min(0).max(100_000_000),
  expectedDeliveryFeeSom: z.number().int().min(0).max(10_000_000).optional(),
  deliveryFeeOnCard: z.boolean().optional(),
}).strict().refine(lineCount, { message: 'lines' }).refine(x => (x.delivery === 'PICKUP') === (x.address === undefined), { message: 'address' });
export type CreateBody = z.output<typeof createSchema>;

/** The customer the order is for; a guest record that was linked to Telegram meanwhile leads to the person's one profile. */
async function customerOf(customerId: string) {
  const row = await db.customer.findUnique({ where: { id: customerId }, select: { id: true, mergedIntoId: true, phone: true, displayName: true, telegramUserId: true, deletedAt: true } });
  const c = row?.mergedIntoId ? await db.customer.findUnique({ where: { id: row.mergedIntoId }, select: { id: true, mergedIntoId: true, phone: true, displayName: true, telegramUserId: true, deletedAt: true } }) : row;
  return c && !c.deletedAt ? c : null;
}

export type AdminQuote = QuoteResponse & { roadM: number | null };
export async function quoteForAdmin(adminId: string, body: z.output<typeof quoteSchema>): Promise<AdminQuote> {
  requireAdmin(adminId);
  const r = await quoteCheckout(body, { isTest: paymentMode() === 'MOCK' });
  const from = r.ok ? r.pickupPoint : null;
  return { ...r, roadM: from ? await drivingMeters(from.lat, from.lng, body.lat ?? null, body.lng ?? null) : null };
}

/** What is stored for a cash order and turned into the order later: everything but who the customer is. */
interface Stored { order: Omit<PlaceOrderInput, 'customerId' | 'telegramUserId' | 'checkoutKey'>; custom: CustomLine[] }

function storedOf(body: CreateBody, phone: string): Stored {
  const pickup = body.delivery === 'PICKUP';
  return {
    custom: body.custom,
    order: {
      restaurantId: body.restaurantId, items: body.items, phone, createdViaBot: true, paymentMode: paymentMode(), paymentMethod: body.paymentMethod, deliveryPreference: body.delivery,
      expectedTotalSom: body.expectedTotalSom,
      ...(body.expectedDeliveryFeeSom !== undefined ? { expectedDeliveryFeeSom: body.expectedDeliveryFeeSom } : {}),
      ...(body.deliveryFeeOnCard && body.paymentMethod === 'CARD' ? { deliveryFeeOnCard: true } : {}),
      ...(pickup ? {} : { addressText: body.address!.text, ...(body.address!.lat !== undefined ? { deliveryLat: body.address!.lat, deliveryLng: body.address!.lng } : {}) }),
      ...(body.delivery === 'TAXI' || body.delivery === 'WALK_OK' ? { autoTaxi: true } : {}),
    },
  };
}

type Tx = Prisma.TransactionClient;
const place = (engine: PaymentEngineV3, x: { stored: Stored; customerId: string; checkoutKey: string; adminId: string; afterCreate: (tx: Tx, order: { id: string; code: string }) => Promise<void> }) =>
  placeOrder(engine, { ...x.stored.order, customerId: x.customerId, checkoutKey: x.checkoutKey }, { admin: { telegramId: x.adminId, custom: x.stored.custom }, afterCreate: x.afterCreate });

const waySelect = { deliveryMode: true, deliveryPreference: true, courierFeeSom: true, taxiFareSom: true } satisfies Prisma.OrderSelect;
/** The price of the way the order carries; null = pickup, on foot, or nobody knows it. */
const waySom = (o: Prisma.OrderGetPayload<{ select: typeof waySelect }>): number | null =>
  (o.deliveryMode === 'PICKUP' || o.deliveryPreference === 'WALK_OK' ? null : o.deliveryMode === 'COURIER' ? o.courierFeeSom : o.taxiFareSom);

class Rehearsed extends Error { constructor(readonly lines: Array<{ name: string; quantity: number; subtotalSom: number }>, readonly deliveryFeeSom: number | null) { super('REHEARSED'); } }

/** Makes the order in a transaction that is then undone: every rule of the real checkout has spoken, and nothing exists. */
async function rehearse(engine: PaymentEngineV3, x: Omit<Parameters<typeof place>[1], 'afterCreate'>): Promise<Rehearsed> {
  try {
    await place(engine, { ...x, afterCreate: async (tx, o) => {
      const row = await tx.order.findUniqueOrThrow({ where: { id: o.id }, select: { ...waySelect, items: { orderBy: { id: 'asc' }, select: { name: true, quantity: true, subtotalSom: true } } } });
      throw new Rehearsed(row.items, waySom(row));
    } });
  } catch (e) {
    if (e instanceof Rehearsed) return e;
    throw e;
  }
  throw new CheckoutError('BUYURTMA_OZGARGAN', 409); // the key already belongs to an order
}

const audit = (tx: Tx, actorId: string, action: string, targetType: string, targetId: string, details: Prisma.InputJsonValue) =>
  tx.adminAuditEvent.create({ data: { actorId, action, targetType, targetId, details } });

export type CreateResult = { state: 'ORDER'; code: string } | { state: 'WAITING'; preparedId: string; expiresAt: string };

export async function createForCustomer(engine: PaymentEngineV3, adminId: string, body: CreateBody, now = new Date()): Promise<CreateResult> {
  requireAdmin(adminId);
  if (acceptanceRequired(paymentMode())) throw new CheckoutError('ADMIN_BUYURTMA_YOPIQ', 409); // the legacy accept-first flow compares every line with the menu
  const customer = await customerOf(body.customerId);
  if (!customer) throw new CheckoutError('XARIDOR_TOPILMADI', 404);

  // A retry of a lost answer: the same order or the same waiting question, untouched.
  const waiting = await db.preparedOrder.findUnique({ where: { checkoutKey: body.checkoutKey } });
  if (waiting) {
    if (waiting.customerId !== customer.id) throw new CheckoutError('CHECKOUT_KEY_BEGONA', 409);
    return { state: 'WAITING', preparedId: waiting.id, expiresAt: waiting.expiresAt.toISOString() };
  }
  const made = await orderOfCheckoutKey(body.checkoutKey);
  if (made) {
    if (made.customerId !== customer.id) throw new CheckoutError('CHECKOUT_KEY_BEGONA', 409);
    return { state: 'ORDER', code: (await db.order.findUniqueOrThrow({ where: { id: made.id }, select: { code: true } })).code };
  }

  const phone = customer.phone ?? body.phone;
  if (!phone) throw new CheckoutError('PHONE_REQUIRED', 400);
  const stored = storedOf(body, phone);
  const common = { stored, customerId: customer.id, checkoutKey: body.checkoutKey, adminId };

  if (body.paymentMethod === 'CARD') {
    const order = await place(engine, { ...common, afterCreate: async (tx, o) => { await audit(tx, adminId, 'ORDER_CREATED', 'Order', o.id, { code: o.code, customLines: body.custom.length }); } });
    if (!order) throw new Error('ORDER_NOT_CREATED');
    return { state: 'ORDER', code: order.code };
  }

  const r = await rehearse(engine, common);
  const p = await db.$transaction(async tx => {
    const row = await tx.preparedOrder.create({ data: {
      checkoutKey: body.checkoutKey, customerId: customer.id, restaurantId: body.restaurantId, createdBy: adminId,
      input: stored as unknown as Prisma.InputJsonValue, lines: r.lines as unknown as Prisma.InputJsonValue,
      totalSom: body.expectedTotalSom, deliveryFeeSom: r.deliveryFeeSom, expiresAt: new Date(now.getTime() + PREPARED_MINUTES * 60_000),
    } });
    await audit(tx, adminId, 'ORDER_PREPARED', 'PreparedOrder', row.id, { totalSom: row.totalSom, customLines: body.custom.length });
    return row;
  });
  return { state: 'WAITING', preparedId: p.id, expiresAt: p.expiresAt.toISOString() };
}

// ---------------------------------------------------------------- the customer's answer
/** `customer`: the verified Telegram id (bot button) or the internal id of the session's profile. Never from a request body. */
export type PreparedOwner = { telegramUserId: string } | { customerId: string };
const ownedBy = (o: PreparedOwner): Prisma.PreparedOrderWhereInput => ('telegramUserId' in o
  ? { customer: { OR: [{ telegramUserId: o.telegramUserId }, { mergedInto: { telegramUserId: o.telegramUserId } }] } }
  : { customer: { OR: [{ id: o.customerId }, { mergedIntoId: o.customerId }] } });
const stale = (): CheckoutError => new CheckoutError('TAYYOR_BUYURTMA_ESKIRGAN', 409);

/** "Tasdiqlayman". null = not this customer's (or no such one). A second tap finds the same order. */
export async function confirmPrepared(engine: PaymentEngineV3, owner: PreparedOwner, preparedId: string, now = new Date()): Promise<{ orderId: string; code: string } | null> {
  const p = await db.preparedOrder.findFirst({ where: { id: preparedId, ...ownedBy(owner) }, include: { order: { select: { id: true, code: true } } } });
  if (!p) return null;
  if (p.order) return { orderId: p.order.id, code: p.order.code };
  if (p.status !== 'WAITING' || p.expiresAt <= now) throw stale();
  const customer = await customerOf(p.customerId);
  if (!customer) throw stale();
  const order = await place(engine, {
    stored: p.input as unknown as Stored, customerId: customer.id, checkoutKey: p.checkoutKey, adminId: p.createdBy,
    afterCreate: async (tx, o) => {
      // The same transaction: a "no", a cancellation or the end of the time a moment earlier wins, and then there is no order.
      const done = await tx.preparedOrder.updateMany({ where: { id: p.id, status: 'WAITING', expiresAt: { gt: now } }, data: { status: 'CONFIRMED', answeredAt: new Date(), orderId: o.id } });
      if (done.count !== 1) throw stale();
      // The way too must cost what the customer has just agreed to.
      const way = waySom(await tx.order.findUniqueOrThrow({ where: { id: o.id }, select: waySelect }));
      if (way !== p.deliveryFeeSom) throw new CheckoutError('NARX_OZGARGAN', 409, { currentTotalSom: p.totalSom, currentDeliveryFeeSom: way });
    },
  });
  if (!order) throw new Error('ORDER_NOT_CREATED');
  return { orderId: order.id, code: order.code };
}

/** "Kerak emas". Saying it twice is fine; an order that exists already is cancelled on its own screen, not here. */
export async function declinePrepared(owner: PreparedOwner, preparedId: string): Promise<'DECLINED' | 'STALE' | null> {
  const p = await db.preparedOrder.findFirst({ where: { id: preparedId, ...ownedBy(owner) }, select: { id: true, status: true } });
  if (!p) return null;
  if (p.status === 'DECLINED') return 'DECLINED';
  return (await db.preparedOrder.updateMany({ where: { id: p.id, status: 'WAITING' }, data: { status: 'DECLINED', answeredAt: new Date() } })).count === 1 ? 'DECLINED' : 'STALE';
}

export interface PreparedLine { name: string; quantity: number; subtotalSom: number }
export interface CustomerPrepared {
  id: string; restaurantName: string; restaurantKind: string; lines: PreparedLine[]; totalSom: number;
  /** Handed to the courier with the food; null = no price of the way (pickup, on foot, or the taxi names its own). */
  deliveryFeeSom: number | null; delivery: string; address: string | null; expiresAt: string;
}
const customerView = (p: Prisma.PreparedOrderGetPayload<{ include: { restaurant: { select: { name: true; kind: true } } } }>): CustomerPrepared => {
  const s = p.input as unknown as Stored;
  return { id: p.id, restaurantName: p.restaurant.name, restaurantKind: p.restaurant.kind, lines: p.lines as unknown as PreparedLine[], totalSom: p.totalSom, deliveryFeeSom: p.deliveryFeeSom,
    delivery: s.order.deliveryPreference ?? 'TAXI', address: s.order.addressText ?? null, expiresAt: p.expiresAt.toISOString() };
};
export async function preparedForCustomer(owner: PreparedOwner, now = new Date()): Promise<CustomerPrepared[]> {
  const rows = await db.preparedOrder.findMany({ where: { ...ownedBy(owner), status: 'WAITING', expiresAt: { gt: now } }, orderBy: { createdAt: 'desc' }, take: 5, include: { restaurant: { select: { name: true, kind: true } } } });
  return rows.map(customerView);
}

/** The Telegram messages that are due (bot/prepared-orders.ts sends each once): cash orders waiting for a yes, card orders waiting for money. */
export async function preparedToAnnounce(now = new Date()): Promise<Array<{ chatId: string; prepared: CustomerPrepared }>> {
  const rows = await db.preparedOrder.findMany({ where: { status: 'WAITING', expiresAt: { gt: now }, customer: { telegramUserId: { not: null } } }, take: 50, orderBy: { createdAt: 'asc' },
    include: { restaurant: { select: { name: true, kind: true } }, customer: { select: { telegramUserId: true } } } });
  return rows.map(r => ({ chatId: r.customer.telegramUserId!, prepared: customerView(r) }));
}
export async function cardOrdersToAnnounce(now = new Date()): Promise<Array<{ chatId: string; orderId: string }>> {
  const rows = await db.order.findMany({
    where: { createdByAdminTelegramId: { not: null }, createdAt: { gt: new Date(now.getTime() - PREPARED_MINUTES * 60_000) }, status: 'PAYMENT_PENDING', payment: { is: { method: { not: 'CASH' } } }, customer: { telegramUserId: { not: null } } },
    take: 50, orderBy: { createdAt: 'asc' }, select: { id: true, customer: { select: { telegramUserId: true } } },
  });
  return rows.map(r => ({ chatId: r.customer.telegramUserId!, orderId: r.id }));
}

// ---------------------------------------------------------------- the administrator's list
export interface AdminPrepared {
  id: string; status: 'WAITING' | 'CONFIRMED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED'; customerName: string | null; customerPhone: string | null; viaTelegram: boolean;
  restaurantName: string; totalSom: number; deliveryFeeSom: number | null; createdAt: string; expiresAt: string; orderCode: string | null;
}
/** What still waits for a customer, and the answers of the last two hours. */
export async function preparedForAdmin(adminId: string, now = new Date()): Promise<AdminPrepared[]> {
  requireAdmin(adminId);
  const rows = await db.preparedOrder.findMany({ where: { createdAt: { gt: new Date(now.getTime() - 2 * 3600_000) } }, orderBy: { createdAt: 'desc' }, take: 20,
    include: { restaurant: { select: { name: true } }, customer: { select: { displayName: true, phone: true, telegramUserId: true } }, order: { select: { code: true } } } });
  return rows.map(p => ({
    id: p.id, status: p.status === 'WAITING' && p.expiresAt <= now ? 'EXPIRED' : p.status as AdminPrepared['status'], customerName: p.customer.displayName,
    customerPhone: (p.input as unknown as Stored).order.phone ?? p.customer.phone, viaTelegram: p.customer.telegramUserId !== null, restaurantName: p.restaurant.name, totalSom: p.totalSom,
    deliveryFeeSom: p.deliveryFeeSom, createdAt: p.createdAt.toISOString(), expiresAt: p.expiresAt.toISOString(), orderCode: p.order?.code ?? null,
  }));
}
export async function cancelPrepared(adminId: string, preparedId: string): Promise<'CANCELLED' | 'STALE' | 'NOT_FOUND'> {
  requireAdmin(adminId);
  return db.$transaction(async tx => {
    const done = await tx.preparedOrder.updateMany({ where: { id: preparedId, status: 'WAITING' }, data: { status: 'CANCELLED', answeredAt: new Date() } });
    if (done.count === 1) { await audit(tx, adminId, 'ORDER_PREPARED_CANCELLED', 'PreparedOrder', preparedId, {}); return 'CANCELLED'; }
    const p = await tx.preparedOrder.findUnique({ where: { id: preparedId }, select: { status: true } });
    return !p ? 'NOT_FOUND' : p.status === 'CANCELLED' ? 'CANCELLED' : 'STALE';
  });
}
