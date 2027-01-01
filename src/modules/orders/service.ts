import { pieceName, weighedItemsOk, weighedPiece, type OrderedItem, type WeighedPiece } from '../pricing/weight.js';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { db } from '../../lib/db.js';
import type { PaymentEngineV3 } from '../payment/engine.js';
import { eligibleCompanyWhere } from '../taxi/assignment.js';
import { openState } from '../restaurant-operations/hours.js';
import { customerSale, saleClock, saleState, type CustomerSale } from '../restaurant-catalog/sale-hours.js';
import { acceptanceRequired, responseTimeoutMs } from '../restaurant/acceptance.js';
import { customerCloseReason } from '../restaurant/close-reason.js';
import { realPaymentsGateActive, realPaymentsOpen } from '../platform/settings.js';
import { CASH_ACCEPTED, CASH_ACTIVE_LIMIT, CASH_PENDING, cashEnabled, loadCashMaxOrderSom } from '../payment/method.js';
import { usableCardCount } from '../payment/pool.js';
import { addToOpenOrder } from './add-to-open.js';
import { addToOpenEnabled } from './additions.js';
import { nearbyOf, walkingOffered } from './nearby.js';
import { PICKUP_ADDRESS_LABEL, pickupAvailable, pickupOpen } from './pickup.js';
import { feeOnCardSom } from '../courier/door-fare.js';
import { priceDelivery, taxiFareSom } from '../courier/quote.js';
import { checkCourierCheckoutAvailability, hasOnlineCourier } from '../courier/dispatch.js';
import { COURIER_FOR_OLD_APP } from '../courier/old-app.js';
import { loadCourierSettings } from '../courier/settings.js';
import { orderVerdict } from '../customer-strikes/service.js';
import { loadFeeConfig } from '../pricing/config.js';
import { feeRuleCode, priceBasket, publicPricing, type PublicPricing } from '../pricing/fee.js';
import { freeUnits, headlineSize, packagingUnits, type PackSize, type PromoDef } from '../promotions/rules.js';

const orderFields = (minItems: 0 | 1) => z.object({
  restaurantId: z.string().min(1),
  /** Exactly one of telegramUserId / customerId identifies the buyer. customerId is the internal id of an Android guest session (never client input). */
  telegramUserId: z.string().regex(/^\d{1,20}$/).optional(),
  customerId: z.string().min(1).max(64).optional(),
  customerName: z.string().trim().max(100).optional(),
  phone: z.string().regex(/^\+998\d{9}$/).optional(),
  /** Required, except for a pickup order (the customer collects it; the server stores PICKUP_ADDRESS_LABEL). */
  addressText: z.string().trim().min(3).max(500).optional(),
  deliveryLat: z.number().min(-90).max(90).optional(),
  deliveryLng: z.number().min(-180).max(180).optional(),
  taxiCompanyId: z.string().min(1).optional(),
  /** Customer does not choose a taxi company: the server assigns one at dispatch (and may fall back to another if one declines). */
  autoTaxi: z.boolean().default(false),
  checkoutKey: z.string().uuid().optional(),
  createdViaBot: z.boolean().default(false),
  allowTaxiFallback: z.boolean().default(false),
  items: z.array(z.object({ productId: z.string().min(1), quantity: z.number().int().min(1).max(30), grams: z.number().int().optional(), sumSom: z.number().int().optional() })).min(minItems).max(20).refine(weighedItemsOk, { message: 'items' }),
  paymentMode: z.enum(['MOCK', 'REAL']).default('MOCK'),
  /** CARD: transfer to the restaurant card (matched from the bank e-mail). CASH: the customer pays the taxi driver on delivery; the restaurant must accept the order first. */
  paymentMethod: z.enum(['CARD', 'CASH']).default('CARD'),
  /** TAXI (default): delivered by taxi. WALK_OK: "my home is close, the restaurant may bring it on foot": only a wish, the restaurant decides at "Tayyor".
   *  PICKUP: "O‘zim olib ketaman", the customer collects it at the restaurant (no address, no taxi; see orders/pickup.ts). */
  deliveryPreference: z.enum(['TAXI', 'WALK_OK', 'PICKUP', 'COURIER']).default('TAXI'),
  /** What the customer saw. A mismatch refuses the order (409 NARX_OZGARGAN) instead of charging a different amount. */
  expectedTotalSom: z.number().int().min(0).max(100_000_000).optional(),
  expectedUnitPrices: z.record(z.string(), z.number().int().min(0)).optional(),
  /** Client-seen fixed DS courier fee (checked server-side on COURIER checkout). */
  expectedDeliveryFeeSom: z.number().int().min(0).max(10_000_000).optional(),
  /** The customer's app said that the price of the way goes on the card together with the food. Older apps never send it: they pay at the door. */
  deliveryFeeOnCard: z.boolean().optional(),
}).refine(x => (x.telegramUserId === undefined) !== (x.customerId === undefined), {
  message: 'Xaridor aniqlanmadi.',
}).refine(x => (x.deliveryLat === undefined) === (x.deliveryLng === undefined), {
  message: 'Lat/lng ikkalasi birga berilishi kerak.',
}).refine(x => !x.createdViaBot || (Boolean(x.phone) && (x.deliveryPreference === 'PICKUP' || x.deliveryPreference === 'COURIER' || Boolean(x.taxiCompanyId) || x.autoTaxi) && Boolean(x.checkoutKey)), {
  message: 'Bot buyurtmasi uchun telefon, taksi (yoki avtomatik tayinlash) va checkoutKey kerak.',
}).refine(x => x.deliveryPreference === 'PICKUP' || x.addressText !== undefined, {
  message: 'Manzil kerak.',
}).refine(x => x.deliveryPreference !== 'PICKUP' || (x.taxiCompanyId === undefined && x.deliveryLat === undefined), {
  message: 'Olib ketish buyurtmasida taksi va manzil nuqtasi bo‘lmaydi.',
});
export const orderSchema = orderFields(1);
/** An administrator may write every line by hand, so the menu part may be empty. */
const adminOrderSchema = orderFields(0);

/** A line that is not on the menu: priceSom is the restaurant's price, the service fee is added like for any dish. Only an administrator writes one (admin-new-order). */
export interface CustomLine { name: string; priceSom: number; quantity: number }
const customId = (i: number): string => `custom:${i}`;

export type PlaceOrderInput = z.input<typeof orderSchema>;

/** A checkout refusal the client can act on (statusCode is honoured by the HTTP error handler; `details` is returned). */
/** Open (unpaid) orders one customer may hold at once. REAL defaults to 2; MOCK is unlimited unless MAX_OPEN_UNPAID_ORDERS is set. 0 = no limit. */
export function maxOpenUnpaidOrders(mode: 'MOCK' | 'REAL', env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.MAX_OPEN_UNPAID_ORDERS?.trim();
  if (raw !== undefined && raw !== '') {
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 && n <= 20 ? n : (mode === 'REAL' ? 2 : 0);
  }
  return mode === 'REAL' ? 2 : 0;
}

export class CheckoutError extends Error {
  constructor(code: string, readonly statusCode: number, readonly details?: unknown) { super(code); }
}

/**
 * unitSom/subtotalSom are what the CUSTOMER pays (service fee included when one applies); baseUnitSom is the restaurant's own menu price.
 * free = the free unit(s) of a 1+1 promotion (priced 0, same productId as the paid line); packaging = the dish's packaging line the server added.
 */
export type CheckoutLine = { productId: string; name: string; unitSom: number; baseUnitSom: number; quantity: number; subtotalSom: number; free?: boolean; packaging?: boolean;
  /** A weighed line: quantity 1, unitSom is the price of the piece. kgSom = the price of 1 kg now. */
  grams?: number; askedSom?: number | null; kgSom?: number;
  /** Written by hand by an administrator: productId is not a real product. */
  custom?: true };
/** The platform's share baked into the prices; ruleCode null = legacy flat commission (nothing was added to the customer's price). promoDiscountSom = menu value of the free units. */
export type CheckoutFee = { baseTotalSom: number; feeSom: number; ruleCode: string | null; pricing?: PublicPricing; promoDiscountSom?: number };
export type CheckoutIssue =
  | { kind: 'RESTAURANT_UNAVAILABLE' }
  | { kind: 'RESTAURANT_CLOSED'; opensNext: { dayOffset: number; dayOfWeek: number; time: string } | null }
  /** saleNote/saleNext: why, when the dish is off by its sale hours or "Bugun tugadi" (absent: unknown, archived or switched off). */
  | { kind: 'PRODUCT_UNAVAILABLE'; productId: string; saleNote?: CustomerSale['saleNote']; saleNext?: CustomerSale['saleNext'] }
  | { kind: 'PRICE_CHANGED'; productId: string; name: string; expectedUnitSom: number; currentUnitSom: number }
  | { kind: 'TOTAL_CHANGED'; expectedTotalSom: number; currentTotalSom: number }
  | { kind: 'TOTAL_TOO_LARGE' };

type Tx = Prisma.TransactionClient | typeof db;
const NO_FEE: CheckoutFee = { baseTotalSom: 0, feeSom: 0, ruleCode: null };

/** Guest buyer: a shared row lock makes a concurrent guest->Telegram merge finish first; if the guest was merged away the order goes to the surviving profile. */
async function guestCustomer(tx: Prisma.TransactionClient, customerId: string, data: { customerName?: string | undefined; phone?: string | undefined }) {
  const rows = await tx.$queryRaw<Array<{ id: string; mergedIntoId: string | null }>>`SELECT "id", "mergedIntoId" FROM "Customer" WHERE "id" = ${customerId} FOR SHARE`;
  if (!rows[0]) throw new Error('XARIDOR_TOPILMADI');
  return tx.customer.update({
    where: { id: rows[0].mergedIntoId ?? rows[0].id },
    data: { ...(data.customerName ? { displayName: data.customerName } : {}), ...(data.phone ? { phone: data.phone } : {}) },
  });
}

/**
 * Server-side checkout validation, shared by order creation and by the quote the Mini App will call before payment:
 * restaurant active and not paused, every product of THIS restaurant and available, prices read from the database (never
 * from the client), and - when the client says what it showed the customer - those prices/total still being current.
 * Pure read; creates nothing. `now` is for tests: the server's clock decides.
 */
export async function validateCheckout(tx: Tx, input: {
  restaurantId: string; items: OrderedItem[];
  expectedTotalSom?: number | undefined; expectedUnitPrices?: Record<string, number> | undefined;
  custom?: readonly CustomLine[] | undefined;
}, now = new Date()): Promise<{ ok: true; lines: CheckoutLine[]; totalSom: number; fee: CheckoutFee; restaurant: { defaultPrepMinutes: number; pickupAddress: string | null; pickupLat: number | null; pickupLng: number | null; walkingDeliveryEnabled: boolean; customerPickupEnabled: boolean; collectsToPlatform: boolean } }
  | { ok: false; issues: CheckoutIssue[]; lines: CheckoutLine[]; totalSom: number; fee: CheckoutFee }> {
  const amounts = new Map<string, number>();
  for (const i of input.items) amounts.set(i.productId, (amounts.get(i.productId) ?? 0) + i.quantity);
  const restaurant = await tx.restaurant.findUnique({ where: { id: input.restaurantId }, select: { isActive: true, isPaused: true, defaultPrepMinutes: true, pickupAddress: true, pickupLat: true, pickupLng: true, workingHours: true, timezone: true, walkingDeliveryEnabled: true, customerPickupEnabled: true, collectsToPlatform: true } });
  if (!restaurant?.isActive || restaurant.isPaused) return { ok: false, issues: [{ kind: 'RESTAURANT_UNAVAILABLE' }], lines: [], totalSom: 0, fee: NO_FEE };
  // Stage 7A: new checkouts respect the configured working hours, in the restaurant's own time zone.
  const hours = openState(restaurant, now);
  if (!hours.open) return { ok: false, issues: [{ kind: 'RESTAURANT_CLOSED', opensNext: hours.opensNext }], lines: [], totalSom: 0, fee: NO_FEE };
  const listed = await tx.product.findMany({ where: { id: { in: [...amounts.keys()] }, restaurantId: input.restaurantId, isAvailable: true, archivedAt: null } });
  // A dish outside its sale hours is refused exactly at the minute (owner 2026-12-19: no grace). Packaging has no hours.
  const clock = saleClock(restaurant, now);
  const offSale = new Map<string, CustomerSale>();
  const products = listed.filter(p => {
    const s = saleState(p, clock);
    if (!s.onSale) offSale.set(p.id, customerSale(s, now));
    return s.onSale;
  });
  const found = new Map(products.map(p => [p.id, p]));
  const issues: CheckoutIssue[] = [];
  for (const id of amounts.keys()) {
    if (found.has(id)) continue;
    const why = offSale.get(id);
    issues.push({ kind: 'PRODUCT_UNAVAILABLE', productId: id, ...(why ? { saleNote: why.saleNote, saleNext: why.saleNext } : {}) });
  }
  // Packaging ("soboy idishi") is never ordered on its own: whatever the client sent for it is ignored and the server adds it for each dish that has packaging:
  // one unit per dish unit, or - when the packaging has sizes (Bobosher, 2026-11-28) - the cheapest set of containers that holds every portion.
  // A packaging product that is switched off or archived is simply not added (the dish can still be ordered).
  // A weighed good: the line is one piece with its own price. An app that knows nothing of weights still orders it by the kilogram, as before.
  const pieces = new Map<string, WeighedPiece>();
  for (const i of input.items) {
    if (i.grams === undefined && i.sumSom === undefined) continue;
    const p = found.get(i.productId);
    if (!p) continue; // already refused above
    const piece = p.soldByWeight ? weighedPiece(p, i.grams !== undefined ? { grams: i.grams } : { sumSom: i.sumSom! }) : null;
    if (piece) pieces.set(p.id, piece); else issues.push({ kind: 'PRODUCT_UNAVAILABLE', productId: p.id });
  }
  const dishes = products.filter(p => !p.isPackaging);
  // A basket of nothing but packaging is not an order.
  if (dishes.length === 0 && issues.length === 0 && !input.custom?.length) for (const id of amounts.keys()) issues.push({ kind: 'PRODUCT_UNAVAILABLE', productId: id });
  const packLines = dishes.map(p => ({ quantity: amounts.get(p.id)!, packagingProductId: p.packagingProductId }));
  const bases = [...packagingUnits(packLines).keys()];
  const packRows = bases.length
    ? await tx.product.findMany({ where: { restaurantId: input.restaurantId, isAvailable: true, archivedAt: null, isPackaging: true, OR: [{ id: { in: bases } }, { packagingBaseId: { in: bases } }] } })
    : [];
  const sizes = packagingSizes(bases, packRows);
  const packNeeded = packagingUnits(packLines, sizes);
  const packById = new Map(packRows.map(p => [p.id, p]));
  // 1+1: the cheaper unit of every pair of a promotion's products is free (a line priced 0 next to the paid one). The restaurant bears it.
  const promos = await loadActivePromotions(tx, input.restaurantId);
  const free = promos.length ? freeUnits(dishes.filter(p => !pieces.has(p.id)).map(p => ({ productId: p.id, baseUnitSom: p.priceSom, quantity: amounts.get(p.id)! })), promos) : new Map<string, number>();
  const freeCount = [...free.values()].reduce((s, n) => s + n, 0);
  // The platform fee is part of the price the customer pays: computed here from the restaurant's own prices and the current fee mode, never from the client.
  const cfgNow = await loadFeeConfig(tx);
  // An order with a free unit carries no platform line: it is shown crossed out as a discount (owner decision 2026-11-01).
  const cfg = freeCount > 0 && cfgNow.mode === 'LINE' && !cfgNow.lineWaived ? { ...cfgNow, lineWaived: true } : cfgNow;
  const custom = new Set((input.custom ?? []).map((_, i) => customId(i)));
  const paid: Array<{ productId: string; name: string; baseUnitSom: number; quantity: number; packaging: boolean; grams?: number; askedSom?: number | null; kgSom?: number }> = [
    ...dishes.map(p => {
      const w = pieces.get(p.id);
      return w ? { productId: p.id, name: pieceName(p.name, w), baseUnitSom: w.priceSom, quantity: 1, packaging: false, grams: w.grams, askedSom: w.askedSom, kgSom: p.priceSom }
        : { productId: p.id, name: p.name, baseUnitSom: p.priceSom, quantity: amounts.get(p.id)! - (free.get(p.id) ?? 0), packaging: false };
    }).filter(l => l.quantity > 0),
    ...(input.custom ?? []).map((l, i) => ({ productId: customId(i), name: l.name, baseUnitSom: l.priceSom, quantity: l.quantity, packaging: false })),
    ...[...packNeeded].map(([id, quantity]) => ({ productId: id, name: packById.get(id)!.name, baseUnitSom: packById.get(id)!.priceSom, quantity, packaging: true })),
  ];
  const priced = priceBasket(paid, cfg);
  // An app built before packaging sizes (the customer APK until it is updated) still counts one container per dish unit and sends that total.
  // Such an order is accepted at the server's total only when that total is not higher than what the app showed: the sizes can only make it cheaper.
  const legacyPack = legacyPackaging(bases, packLines, sizes, packById);
  const legacyTotalSom = legacyPack ? priceBasket([...paid.filter(l => !l.packaging), ...legacyPack], cfg).totalSom : null;
  const lines: CheckoutLine[] = priced.lines.map(l => ({ productId: l.productId, name: l.name, unitSom: l.unitSom, baseUnitSom: l.baseUnitSom, quantity: l.quantity, subtotalSom: l.subtotalSom, ...(l.packaging ? { packaging: true } : {}), ...(custom.has(l.productId) ? { custom: true as const } : {}), ...(l.grams !== undefined ? { grams: l.grams, askedSom: l.askedSom ?? null, kgSom: l.kgSom! } : {}) }));
  let promoDiscountSom = 0;
  for (const p of dishes) {
    const n = free.get(p.id) ?? 0;
    if (n > 0) { lines.push({ productId: p.id, name: `${p.name} (1+1, bepul)`, unitSom: 0, baseUnitSom: 0, quantity: n, subtotalSom: 0, free: true }); promoDiscountSom += n * p.priceSom; }
  }
  const totalSom = priced.totalSom;
  const fee: CheckoutFee = { baseTotalSom: priced.baseTotalSom, feeSom: priced.feeSom, ruleCode: feeRuleCode(cfg), pricing: publicPricing(cfgNow), promoDiscountSom };
  if (!Number.isSafeInteger(totalSom) || totalSom > 100_000_000) issues.push({ kind: 'TOTAL_TOO_LARGE' });
  for (const l of lines) {
    if (l.free || l.packaging) continue; // the app does not send prices for these: it derives them from the dish
    const expected = input.expectedUnitPrices?.[l.productId];
    if (expected !== undefined && expected !== l.unitSom) {
      issues.push({ kind: 'PRICE_CHANGED', productId: l.productId, name: l.name, expectedUnitSom: expected, currentUnitSom: l.unitSom });
    }
  }
  const legacyMatch = legacyTotalSom !== null && input.expectedTotalSom === legacyTotalSom && totalSom <= legacyTotalSom;
  if (input.expectedTotalSom !== undefined && input.expectedTotalSom !== totalSom && !legacyMatch && issues.every(i => i.kind !== 'PRODUCT_UNAVAILABLE')) {
    issues.push({ kind: 'TOTAL_CHANGED', expectedTotalSom: input.expectedTotalSom, currentTotalSom: totalSom });
  }
  return issues.length ? { ok: false, issues, lines, totalSom, fee } : { ok: true, lines, totalSom, fee, restaurant };
}

type PackRow = { id: string; name: string; priceSom: number; packagingCapacity: number | null; packagingBaseId: string | null };

/** The sizes each base packaging can be sold in now: the base itself (when on sale) and its bigger sizes. A missing capacity = 1 portion. */
export function packagingSizes(bases: string[], rows: PackRow[]): Map<string, PackSize[]> {
  return new Map(bases.map(b => [b, rows.filter(r => r.id === b || r.packagingBaseId === b).map(r => ({ id: r.id, capacity: r.packagingCapacity ?? 1, priceSom: r.priceSom }))]));
}

/** True when a base packaging is sold by capacity (a size holds more than one portion), i.e. an older app would count it differently. */
const sizedFamily = (family: PackSize[] | undefined): boolean => !!family && family.some(s => s.capacity > 1);

/**
 * The packaging lines as an app built before sizes would add them: one unit per dish unit of the packaging the menu names for the dish
 * (the base when on sale, else its smallest size on sale; see menuPackaging). Null when no packaging of the basket has sizes.
 */
function legacyPackaging(bases: string[], lines: Array<{ quantity: number; packagingProductId: string | null }>, sizes: Map<string, PackSize[]>, rows: Map<string, PackRow>) {
  if (!bases.some(b => sizedFamily(sizes.get(b)))) return null;
  const out: Array<{ productId: string; name: string; baseUnitSom: number; quantity: number; packaging: boolean }> = [];
  for (const b of bases) {
    const head = headlineSize(b, sizes.get(b) ?? []);
    if (!head) continue;
    const quantity = lines.reduce((n, l) => n + (l.packagingProductId === b ? l.quantity : 0), 0);
    out.push({ productId: head.id, name: rows.get(head.id)!.name, baseUnitSom: head.priceSom, quantity, packaging: true });
  }
  return out;
}

/** The restaurant's switched-on promotions with the products they cover. */
async function loadActivePromotions(tx: Tx, restaurantId: string): Promise<PromoDef[]> {
  const rows = await tx.promotion.findMany({ where: { restaurantId, isActive: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, maxFreePerOrder: true, products: { select: { productId: true } } } });
  return rows.map(r => ({ id: r.id, maxFreePerOrder: r.maxFreePerOrder, productIds: r.products.map(p => p.productId) }));
}

/** Maps validation issues onto the error codes the existing callers and the HTTP handler already understand. */
export function checkoutErrorFor(issues: CheckoutIssue[], lines: CheckoutLine[], totalSom: number, pricing?: PublicPricing): CheckoutError {
  if (issues.some(i => i.kind === 'RESTAURANT_UNAVAILABLE')) return new CheckoutError('RESTORAN_BUYURTMA_QABUL_QILMAYDI', 409);
  if (issues.some(i => i.kind === 'RESTAURANT_CLOSED')) return new CheckoutError('RESTORAN_YOPIQ', 409, { issues });
  if (issues.some(i => i.kind === 'PRODUCT_UNAVAILABLE')) return new CheckoutError('MAHSULOT_MAVJUD_EMAS', 409, { issues });
  if (issues.some(i => i.kind === 'TOTAL_TOO_LARGE')) return new CheckoutError('BUYURTMA_SUMMASI_JUDA_KATTA', 400);
  // `pricing` lets the app re-price with the model the server uses right now (the platform may have switched it since the cart was built).
  return new CheckoutError('NARX_OZGARGAN', 409, { issues, currentLines: lines, currentTotalSom: totalSom, ...(pricing ? { pricing } : {}) });
}
type PlaceOrderData = z.output<typeof orderSchema>;

export function paymentView(p: {
  id: string; number: number; status: string; amountTiyin: bigint; method?: string;
  card: { last4: string; label: string; isTest: boolean } | null; expiresAt: Date | null;
} | null) {
  return p ? {
    id: p.id, number: p.number, status: p.status, method: p.method ?? 'CARD',
    amountSom: Number(p.amountTiyin / 100n),
    card: p.card && { last4: p.card.last4, label: p.card.label, isTest: p.card.isTest },
    expiresAt: p.expiresAt,
  } : null;
}

export async function orderDetails(orderId: string) {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      customer: { select: { telegramUserId: true } },
      restaurant: { select: { name: true } },
      taxiCompany: { select: { name: true } },
      items: { where: { supersededAt: null }, select: { name: true, unitSom: true, quantity: true, subtotalSom: true } },
      payment: { include: { card: true } },
    },
  });
  if (!order) return null;
  return {
    id: order.id, number: order.number, code: order.code, status: order.status,
    totalSom: order.totalSom, addressText: order.addressText,
    phone: order.phoneSnapshot, customerTelegramUserId: order.customer.telegramUserId,
    restaurantName: order.restaurant.name, taxiCompanyName: order.taxiCompany?.name ?? null,
    items: order.items, payment: paymentView(order.payment),
    closeReason: customerCloseReason(order),
  };
}

/** The order a checkoutKey belongs to: the one it created, or the open one its dishes were added to. */
export async function orderOfCheckoutKey(checkoutKey: string, tx: Tx = db): Promise<{ id: string; customerId: string } | null> {
  return await tx.order.findUnique({ where: { checkoutKey }, select: { id: true, customerId: true } })
    ?? (await tx.orderAddition.findUnique({ where: { checkoutKey }, select: { order: { select: { id: true, customerId: true } } } }))?.order ?? null;
}

function hasUniqueConstraint(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** beforeCreate runs in the checkout's own transaction (payment lock held), before anything is checked or created: if it throws, or the checkout is
 *  refused afterwards, all of it is undone. Used by orders/replace.ts to close the order this one takes the place of. */
export async function placeOrder(engine: PaymentEngineV3, input: PlaceOrderInput, opts: { beforeCreate?: (tx: Prisma.TransactionClient) => Promise<void>;
  /** Runs in the same transaction right after the order row exists: if it throws, there is no order. */
  afterCreate?: (tx: Prisma.TransactionClient, order: { id: string; code: string }) => Promise<void>;
  /** The order is put together by an administrator for this customer; `custom` = the lines that are not on the menu. */
  admin?: { telegramId: string; custom: readonly CustomLine[] } } = {}) {
  const data: PlaceOrderData = (opts.admin?.custom.length ? adminOrderSchema : orderSchema).parse(input);
  if (process.env.NODE_ENV === 'production' && data.paymentMode === 'MOCK') {
    const error = new Error('Mock payments disabled in production') as Error & { statusCode: number };
    error.statusCode = 403;
    throw error;
  }
  // REAL orders are Telegram-originated only (the customer bot / the Telegram Mini App): the whole payment and dispatch chain is
  // keyed to a Telegram customer identity. `createdViaBot` therefore means "created through the Telegram customer channel".
  if (data.paymentMode === 'REAL' && !data.createdViaBot) {
    const error = new Error('REAL orders can only be created through the Telegram bot') as Error & { statusCode: number };
    error.statusCode = 422;
    throw error;
  }
  const amounts = new Map<string, number>();
  for (const i of data.items) amounts.set(i.productId, (amounts.get(i.productId) ?? 0) + i.quantity);
  if ([...amounts.values()].some(quantity => quantity > 30)) {
    const error = new Error('Too many units per product') as Error & { statusCode: number };
    error.statusCode = 400;
    throw error;
  }

  // A double-tap or retried callback must not create a second order/payment.
  async function previouslyCreated() {
    if (!data.checkoutKey) return null;
    const found = await orderOfCheckoutKey(data.checkoutKey);
    const existing = found && await db.order.findUnique({ where: { id: found.id }, include: { customer: true } });
    if (!existing) return null;
    if (data.customerId ? existing.customerId !== data.customerId : existing.customer.telegramUserId !== data.telegramUserId) {
      throw new Error('CHECKOUT_KEY_BEGONA');
    }
    return orderDetails(existing.id);
  }
  const existing = await previouslyCreated();
  if (existing) return existing;

  // Stage 6F: the order is created already validated; unless the legacy manual-acceptance flag is on there is no waiting
  // state. It starts as PAYMENT_PENDING with its single payment attempt, created under the payment lock. NOT paid yet.
  const isCash = data.paymentMethod === 'CASH';
  const isPickup = data.deliveryPreference === 'PICKUP';
  const waiting = acceptanceRequired(data.paymentMode);
  if (isCash && waiting) throw new CheckoutError('NAQD_TOLOV_YOPIQ', 409); // the legacy accept-first flow has no cash step
  if (isPickup && waiting) throw new CheckoutError('OLIB_KETISH_MAVJUD_EMAS', 409); // nor a pickup step
  const deadline = waiting ? new Date(Date.now() + responseTimeoutMs()) : null;
  // "Shirin" mode: this restaurant checks the money itself (Restaurant.manualPaymentCheck). Real card orders only; cash and the legacy accept-first flow are unchanged.
  const manualCheck = !isCash && !waiting && data.paymentMode === 'REAL'
    && Boolean((await db.restaurant.findUnique({ where: { id: data.restaurantId }, select: { manualPaymentCheck: true } }))?.manualPaymentCheck);
  // One order instead of two (add-to-open.ts): a second cash order to the same door joins the first while the food is still in the kitchen. Not for an order
  // that takes another one's place. Whatever goes wrong here changes nothing (one transaction) and the checkout goes on as an order of its own.
  if (isCash && !isPickup && !waiting && data.createdViaBot && !opts.beforeCreate && !opts.admin && (await addToOpenEnabled())) {
    const joined = await engine.runLocked(async tx => {
      const checked = await validateCheckout(tx, data);
      return checked.ok ? addToOpenOrder(tx, data, checked) : null;
    }).catch(err => { console.error('[ADD TO OPEN ORDER]', err instanceof Error ? err.message : 'Unknown error'); return null; });
    if (joined) return orderDetails(joined);
  }
  try {
    const buildOrder = async (tx: Prisma.TransactionClient) => {
      if (data.checkoutKey) {
        const found = await orderOfCheckoutKey(data.checkoutKey, tx);
        if (found) throw new Error('CHECKOUT_ALREADY_CREATED');
      }
      await opts.beforeCreate?.(tx);
      // Stage 9: in production a REAL order is taken only while an administrator has the payments door open (/payments).
      if (data.paymentMode === 'REAL' && realPaymentsGateActive() && !(await realPaymentsOpen(tx))) throw new CheckoutError('TOLOV_YOPIQ', 409);
      const courierAvail = await checkCourierCheckoutAvailability(tx, { deliveryPreference: data.deliveryPreference });
      if (!courierAvail.ok) throw new CheckoutError(courierAvail.reason, 409);
      const checked = await validateCheckout(tx, { ...data, custom: opts.admin?.custom });
      if (!checked.ok) throw checkoutErrorFor(checked.issues, checked.lines, checked.totalSom, checked.fee.pricing);
      // Walking delivery exists only at restaurants that switched it on and only next door; the app does not offer it elsewhere, so a request for it is refused rather
      // than silently turned into a taxi. An unpaid order that is placed again (replace.ts) keeps what it was given.
      if (data.deliveryPreference === 'WALK_OK' && !(opts.beforeCreate ? checked.restaurant.walkingDeliveryEnabled
        : walkingOffered(checked.restaurant, await nearbyOf(checked.restaurant, { lat: data.deliveryLat, lng: data.deliveryLng })))) throw new CheckoutError('PIYODA_YETKAZISH_MAVJUD_EMAS', 409);
      // Pickup: only where the restaurant allows it and after the administrator opened it (/pickup); never silently turned into a taxi.
      if (isPickup && !pickupAvailable(checked.restaurant, await pickupOpen(tx))) throw new CheckoutError('OLIB_KETISH_MAVJUD_EMAS', 409);
      let courierFields: { deliveryMode: 'COURIER'; courierFeeSom: number; courierDsShareSom: number; courierFromZoneId: string | null; courierToZoneId: string | null; taxiFareSom: number | null } | null = null;
      if (data.deliveryPreference === 'COURIER') {
        const courierSettings = await loadCourierSettings(tx);
        if (!courierSettings.modeEnabled) throw new CheckoutError('KURYER_MAVJUD_EMAS', 409);
        if (data.deliveryLat === undefined || data.deliveryLng === undefined) throw new CheckoutError('KURYER_NUQTA_KERAK', 400);
        const q = await priceDelivery(tx, { restaurant: checked.restaurant, customer: [data.deliveryLat, data.deliveryLng], sharePercent: courierSettings.sharePercent });
        if (!q.ok) throw new CheckoutError('KURYER_ZONA_TASHQARISIDA', 409, { reason: q.reason });
        if (data.expectedDeliveryFeeSom !== undefined && data.expectedDeliveryFeeSom !== q.priceSom) {
          throw new CheckoutError('NARX_OZGARGAN', 409, { currentTotalSom: checked.totalSom, currentDeliveryFeeSom: q.priceSom });
        }
        courierFields = {
          deliveryMode: 'COURIER',
          courierFeeSom: q.priceSom,
          courierDsShareSom: q.dsShareSom,
          courierFromZoneId: q.fromZoneId,
          courierToZoneId: q.toZoneId,
          taxiFareSom: q.atDoor ? q.priceSom : null, // paid at the door, not by card
        };
      }
      // An older app can only ask for a taxi and never says a price of the way: a DS courier on duty takes its order (courier/old-app.ts).
      // Only with a price paid at the door: a zone price would go onto the card, and this customer has not seen it. Anything missing = taxi, as before.
      let forOldApp = false;
      if (data.deliveryPreference === 'TAXI' && data.createdViaBot && !waiting && data.expectedDeliveryFeeSom === undefined && data.deliveryLat !== undefined && data.deliveryLng !== undefined) {
        const courierSettings = await loadCourierSettings(tx);
        if (courierSettings.modeEnabled && (await hasOnlineCourier(tx))) {
          const q = await priceDelivery(tx, { restaurant: checked.restaurant, customer: [data.deliveryLat, data.deliveryLng], sharePercent: courierSettings.sharePercent });
          if (q.ok && q.atDoor) {
            forOldApp = true;
            courierFields = { deliveryMode: 'COURIER', courierFeeSom: q.priceSom, courierDsShareSom: q.dsShareSom, courierFromZoneId: q.fromZoneId, courierToZoneId: q.toZoneId, taxiFareSom: q.priceSom };
          }
        }
      }
      if (isCash) {
        if (!(await cashEnabled(tx))) throw new CheckoutError('NAQD_TOLOV_YOPIQ', 409);
        const cashMax = await loadCashMaxOrderSom(tx);
        if (checked.totalSom > cashMax) throw new CheckoutError('NAQD_SUMMA_JUDA_KATTA', 409, { maxSom: cashMax });
      }
      // New flow only: the order is payable immediately, so a REAL order must already be dispatchable. (The legacy accept-first flow
      // keeps its old behaviour: the restaurant sets the pickup address before accepting.)
      if (!waiting && data.paymentMode === 'REAL' && !checked.restaurant.pickupAddress?.trim()) throw new CheckoutError('RESTORAN_OLIB_KETISH_MANZILI_YOQ', 409);
      // Stage 8B: a REAL order needs at least one approved, enabled card; otherwise the payment would wait in the queue and expire.
      const taxiFare = isPickup || courierFields ? null : await taxiFareSom(tx, checked.restaurant, { lat: data.deliveryLat, lng: data.deliveryLng });
      // The customer saw a price of the way and it has moved since: ask again, never charge another one.
      if (!isPickup && !courierFields && data.expectedDeliveryFeeSom !== undefined && data.expectedDeliveryFeeSom !== taxiFare) {
        throw new CheckoutError('NARX_OZGARGAN', 409, { currentTotalSom: checked.totalSom, currentDeliveryFeeSom: taxiFare });
      }
      // On the card only what the customer saw and agreed to put there; an order the restaurant may bring on foot has no price of the way yet.
      let fareOnCard: number | null = null;
      if (data.deliveryFeeOnCard && !isCash && !isPickup && !waiting && data.deliveryPreference !== 'WALK_OK' && data.expectedDeliveryFeeSom !== undefined) {
        fareOnCard = courierFields ? courierFields.taxiFareSom : taxiFare;
        // The restaurant stopped using the platform's cards a moment ago: the shown split is wrong, so ask again.
        if (fareOnCard !== null && !checked.restaurant.collectsToPlatform) throw new CheckoutError('NARX_OZGARGAN', 409, { currentTotalSom: checked.totalSom, currentDeliveryFeeSom: fareOnCard });
      }
      const cardChargeSom = checked.totalSom + feeOnCardSom({ ...(courierFields ?? {}), fareOnCardSom: fareOnCard });
      if (!isCash && data.paymentMode === 'REAL' && (await usableCardCount(tx, data.restaurantId, cardChargeSom)) === 0) {
        throw new CheckoutError('RESTORAN_TOLOV_QABUL_QILMAYDI', 409);
      }
      if (!isPickup && !courierFields && !data.taxiCompanyId && data.autoTaxi) {
        // Automatic assignment needs at least one company that can be booked right now, otherwise the order would stall after payment.
        if (!(await tx.taxiCompany.findFirst({ where: eligibleCompanyWhere(), select: { id: true } }))) throw new CheckoutError('TAKSI_XIZMATI_MAVJUD_EMAS', 409);
      }
      if (data.taxiCompanyId) {
        const taxi = await tx.taxiCompany.findUnique({ where: { id: data.taxiCompanyId } });
        if (!taxi?.isActive) throw new Error('TAKSI_XIZMATI_MAVJUD_EMAS');
        if (data.paymentMode === 'REAL' && !taxi.operatorTelegramUserId && !(await tx.taxiCredential.count({ where: { taxiCompanyId: taxi.id } }))) throw new Error('TAKSI_OPERATOR_BIRIKTIRILMAGAN');
      }
      const { lines, totalSom, fee } = checked; // prices below are the frozen, server-read snapshot
      const customer = data.customerId
        ? await guestCustomer(tx, data.customerId, data)
        : await tx.customer.upsert({
          where: { telegramUserId: data.telegramUserId! },
          create: { telegramUserId: data.telegramUserId!, displayName: data.customerName, phone: data.phone },
          update: {
            ...(data.customerName ? { displayName: data.customerName } : {}),
            ...(data.phone ? { phone: data.phone } : {}),
          },
        });
      // Owner decision 2026-10-30 (customer-strikes): a blocked customer orders nothing; a customer with a strike cannot pay in cash. Cash uses the
      // existing "cash is closed" code so clients that are already installed show a sensible message.
      const verdict = await orderVerdict(tx, customer.id, { cash: isCash });
      if (verdict === 'BLOCKED') throw new CheckoutError('MIJOZ_BLOKLANGAN', 403);
      if (verdict === 'CASH_OFF') throw new CheckoutError('NAQD_TOLOV_YOPIQ', 409);
      // Stage 8C: every unpaid REAL order holds one (card, amount) slot for up to the payment window; with 3-4 cards a few open orders
      // from one customer could block everybody else. Expired attempts were already swept (engine.createCheckout runs expireWithin first).
      const openLimit = maxOpenUnpaidOrders(data.paymentMode);
      if (openLimit > 0) {
        const open = await tx.order.count({
          where: { customerId: customer.id, status: { in: ['PAYMENT_PENDING', 'WAITING_RESTAURANT'] }, paymentIsTest: data.paymentMode === 'MOCK' },
        });
        if (open >= openLimit) throw new CheckoutError('KOP_TOLANMAGAN_BUYURTMA', 429);
      }
      // Cash is a promise to pay a courier: a customer may only hold a couple of unfinished cash orders at once.
      if (isCash && (await tx.order.count({
        where: { customerId: customer.id, payment: { is: { method: 'CASH', status: { in: [CASH_PENDING, CASH_ACCEPTED] } } },
          status: { in: ['PAYMENT_PENDING', 'PAYMENT_CONFIRMED', 'PREPARING', 'READY', 'TAXI_REQUESTED', 'DRIVER_ASSIGNED', 'DELIVERY_ASSUMED'] } },
      })) >= CASH_ACTIVE_LIMIT) throw new CheckoutError('KOP_NAQD_BUYURTMA', 429);
      const created = await tx.order.create({
        data: {
          restaurantId: data.restaurantId, customerId: customer.id,
          addressText: isPickup ? PICKUP_ADDRESS_LABEL : data.addressText!,
          deliveryLat: data.deliveryLat, deliveryLng: data.deliveryLng,
          phoneSnapshot: data.phone, taxiCompanyId: data.taxiCompanyId, deliveryPreference: data.deliveryPreference,
          // A pickup order is a pickup from the start: the customer chose it, nobody decides later (database check Order_pickup_consistent).
          fareOnCardSom: fareOnCard,
          ...(courierFields ?? { taxiFareSom: taxiFare, ...(isPickup ? { deliveryMode: 'PICKUP' } : {}) }),
          // deliveryPreference stays TAXI (what the app asked for); the event says why a courier brings it.
          ...(forOldApp ? { events: { create: { actorTelegramId: 'SYSTEM', actorType: 'SYSTEM', action: COURIER_FOR_OLD_APP, fromStatus: 'PAYMENT_PENDING', toStatus: 'PAYMENT_PENDING', details: { deliveryFeeSom: courierFields!.courierFeeSom } } } } : {}),
          ...(opts.admin ? { createdByAdminTelegramId: opts.admin.telegramId } : {}),
          checkoutKey: data.checkoutKey, createdViaBot: data.createdViaBot,
          allowTaxiFallback: !isPickup && (data.allowTaxiFallback || data.autoTaxi), // automatic assignment implies trying another company when one declines
          totalSom, status: waiting ? 'WAITING_RESTAURANT' : 'PAYMENT_PENDING',
          // A fee order keeps the restaurant's own prices next to what the customer pays, and the platform's frozen share (the commission later).
          ...(fee.ruleCode ? { baseTotalSom: fee.baseTotalSom, serviceFeeSom: fee.feeSom, feeRuleCode: fee.ruleCode } : {}),
          ...(fee.promoDiscountSom ? { promoDiscountSom: fee.promoDiscountSom } : {}),
          items: { create: lines.map(l => ({ productId: l.custom ? null : l.productId, ...(l.custom ? { custom: true } : {}), name: l.name, unitSom: l.unitSom, quantity: l.quantity, subtotalSom: l.subtotalSom, ...(l.grams ? { grams: l.grams, askedSom: l.askedSom ?? null } : {}), ...(fee.ruleCode ? { baseUnitSom: l.baseUnitSom } : {}) })) },
          paymentIsTest: data.paymentMode === 'MOCK', restaurantDeadlineAt: deadline,
          // The preparation time the customer is told at checkout; cooking later reuses exactly this value.
          ...(waiting ? {} : { estimatedPrepMinutes: checked.restaurant.defaultPrepMinutes }),
        },
      });
      await opts.afterCreate?.(tx, created);
      return created;
    };
    if (waiting) {
      const order = await db.$transaction(async tx => {
        const created = await buildOrder(tx);
        await tx.orderEvent.create({ data: {
          orderId: created.id, actorTelegramId: data.telegramUserId ?? `guest:${data.customerId}`, actorType: 'CUSTOMER', action: 'PLACED',
          fromStatus: 'WAITING_RESTAURANT', toStatus: 'WAITING_RESTAURANT',
          details: { totalSom: created.totalSom, deadline: deadline!.toISOString() },
        } });
        return created;
      });
      return orderDetails(order.id);
    }
    const { order } = await (isCash ? engine.createCashCheckout(buildOrder, data.paymentMode === 'MOCK')
      : manualCheck ? engine.createManualCheckout(buildOrder).catch(e => {
        // No usable card (or the switch was turned off a moment ago): the same "this restaurant cannot take payments now" answer as the normal flow.
        throw e instanceof Error && (e.message === 'RESTORAN_TOLOV_QABUL_QILMAYDI' || e.message === 'QOLDA_TEKSHIRUV_YOQILMAGAN') ? new CheckoutError('RESTORAN_TOLOV_QABUL_QILMAYDI', 409) : e;
      })
      : engine.createCheckout(buildOrder, data.paymentMode === 'MOCK'));
    return orderDetails(order.id);
  } catch (error) {
    if ((hasUniqueConstraint(error) || (error instanceof Error && error.message === 'CHECKOUT_ALREADY_CREATED')) && data.checkoutKey) {
      const retried = await previouslyCreated();
      if (retried) return retried;
    }
    throw error;
  }
}
