import { z } from 'zod';
import { db } from '../../lib/db.js';
import { priceDelivery, publicFare, type PublicFare } from '../courier/quote.js';
import { hasOnlineCourier } from '../courier/dispatch.js';
import type { CourierQuote as PricingCourierQuote } from '../courier/pricing.js';
import { loadCourierSettings } from '../courier/settings.js';
import { CUSTOMER_REASONS, UNPAID_REASONS } from '../refunds/workflow.js';
import { CANCEL_NOTE_MAX } from './cancel-event.js';
import { paymentOptions, type PaymentOptions } from '../payment/options.js';
import { loadFeeConfig } from '../pricing/config.js';
import { publicPricing, type PublicPricing } from '../pricing/fee.js';
import { weighedItemsOk } from '../pricing/weight.js';
import { validateCheckout, type CheckoutIssue, type CheckoutLine, type CustomLine, type PlaceOrderInput } from './service.js';
import { nearbyOf, walkingOffered, type Nearby } from './nearby.js';
import { pickupAvailable, pickupOpen } from './pickup.js';

/**
 * Stage 6F: the backend contract for the future Telegram Mini App checkout. NO HTTP route is registered here on purpose:
 * the Mini App needs authentication first (Telegram WebApp `initData` verified server-side with the bot token and a freshness
 * window), which belongs to the Mini App stage. These schemas and functions are the reviewed, tested building blocks; see
 * docs/MINIAPP_API_CONTRACT.md for the endpoint layout.
 *
 * Rules the contract enforces:
 *  - the customer's identity is NEVER in the body (it comes from the verified initData) - bodies are strict;
 *  - prices are never trusted from the client: the client only states what it SHOWED, and a mismatch refuses the order;
 *  - cancellation takes at most a reason code - never a bank account, card number or reference.
 */
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
// grams / sumSom: a good sold by weight, one piece (orders/service.ts checks the limits and the price).
const items = z.array(z.object({ productId: id, quantity: z.number().int().min(1).max(30), grams: z.number().int().min(10).max(10_000).optional(), sumSom: z.number().int().min(100).max(100_000_000).optional() }).strict()).min(1).max(20)
  .refine(weighedItemsOk, { message: 'items' });

export const quoteRequestSchema = z.object({
  restaurantId: id,
  items,
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
}).strict().refine(x => (x.lat === undefined) === (x.lng === undefined), { message: 'lat/lng together' });

/** An address sent inline with the order (not yet saved). `save` stores it in the customer's profile after the order is created. */
const inlineAddress = z.object({
  label: z.string().trim().min(1).max(30).optional(),
  addressText: z.string().trim().min(3).max(500),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  save: z.boolean().optional(),
}).strict().refine(x => (x.lat === undefined) === (x.lng === undefined), { message: 'lat/lng together' });

export const checkoutRequestSchema = z.object({
  /** Idempotency key: a retry with the same key returns the first order and never creates a second one. */
  checkoutKey: z.string().uuid(),
  restaurantId: id,
  items,
  /** What the customer saw. Required: the order is refused with 409 NARX_OZGARGAN if the current total differs. */
  expectedTotalSom: z.number().int().min(0).max(100_000_000),
  expectedUnitPrices: z.record(id, z.number().int().min(0)).optional(),
  /** Exactly one of: a saved address of THIS customer, or an inline address. Neither for a pickup order (the customer collects it). */
  addressId: id.optional(),
  address: inlineAddress.optional(),
  /** Optional: the saved profile phone is used when omitted. A phone sent here is remembered for next time. */
  phone: z.string().trim().regex(/^\+998\d{9}$/).optional(),
  /** The taxi service the customer picked on the checkout screen. Omitted (older app versions): the server assigns one at dispatch and may fall back. */
  taxiCompanyId: id.optional(),
  /** How the customer pays. Omitted (older app versions): CARD, exactly as before. */
  paymentMethod: z.enum(['CARD', 'CASH']).optional(),
  /** Omitted (older app versions): TAXI. WALK_OK = the customer allows the restaurant to bring the order on foot (the restaurant still decides).
   *  PICKUP = "O‘zim olib ketaman": the customer collects it at the restaurant; no address and no taxi service are sent.
   *  COURIER = fixed-price DS Kuryer delivery inside mapped zones. */
  deliveryPreference: z.enum(['TAXI', 'WALK_OK', 'PICKUP', 'COURIER']).optional(),
  /** Client-seen courier delivery fee (checked server-side on COURIER checkout). */
  expectedDeliveryFeeSom: z.number().int().min(0).max(10_000_000).optional(),
  /** true = the app showed one card sum, food + way (`fare.onCard` of the quote). Omitted (older apps): the way is paid at the door. */
  deliveryFeeOnCard: z.boolean().optional(),
}).strict().refine(x => x.deliveryPreference === 'PICKUP'
  ? x.addressId === undefined && x.address === undefined && x.taxiCompanyId === undefined
  : (x.addressId === undefined) !== (x.address === undefined), { message: 'addressId yoki address' })
  .refine(x => x.deliveryPreference !== 'COURIER' || x.taxiCompanyId === undefined, { message: 'Kuryer buyurtmasida taksi tanlanmaydi' });
// A chosen company is the customer's decision (the delivery price is the taxi service's own): no silent fallback to another one.

/** Both lists: an unpaid order answers with UNPAID_REASONS, a paid one with CUSTOMER_REASONS. `note` = the customer's own words under "Boshqa sabab". */
export const customerCancelRequestSchema = z.object({ reasonCode: z.enum([...CUSTOMER_REASONS, ...UNPAID_REASONS]).optional(), note: z.string().trim().max(CANCEL_NOTE_MAX).optional() }).strict();
/** The customer keeps the dishes but pays in cash, or collects them (orders/replace.ts). */
export const replaceRequestSchema = z.object({ to: z.enum(['CASH', 'PICKUP']) }).strict();

export type CourierQuote =
  | { modeEnabled: false }
  | { modeEnabled: true; available: true; priceSom: number; taxiBackup: boolean }
  | { modeEnabled: true; available: false; reason: 'NO_COURIER' | 'NO_POINT' | Extract<PricingCourierQuote, { ok: false }>['reason']; taxiBackup: boolean };

export type QuoteResponse =
  | { ok: true; lines: CheckoutLine[]; totalSom: number; baseTotalSom: number; pricing: PublicPricing; paymentOptions: PaymentOptions; estimatedPrepMinutes: number; walkingAvailable: boolean;
    /** "O‘zim olib ketaman" may be chosen (the restaurant allows it and the administrator opened it), and where the customer collects the order. */
    pickupAvailable: boolean; pickupAddress: string | null; pickupPoint: { lat: number; lng: number } | null; courier?: CourierQuote;
    /** The customer is a short walk from the restaurant (along the streets): the app then offers only walking and pickup. null = far, or not known. */
    nearby: Nearby | null;
    /** The price of the way by the km tariff, on the card with the food when `onCard`, otherwise handed over at the door; never a part of totalSom. null = the tariff is off. */
    fare: PublicFare | null }
  | { ok: false; issues: CheckoutIssue[]; lines: CheckoutLine[]; totalSom: number; baseTotalSom: number; pricing: PublicPricing };

async function buildCourierQuote(
  input: { lat?: number | undefined; lng?: number | undefined },
  restaurant: { pickupLat: number | null; pickupLng: number | null },
): Promise<CourierQuote> {
  const settings = await loadCourierSettings(db);
  if (!settings.modeEnabled) return { modeEnabled: false };
  if (!(await hasOnlineCourier(db)) && !settings.taxiBackup) {
    return { modeEnabled: true, available: false, reason: 'NO_COURIER', taxiBackup: false };
  }
  if (input.lat === undefined || input.lng === undefined) {
    return { modeEnabled: true, available: false, reason: 'NO_POINT', taxiBackup: settings.taxiBackup };
  }
  const q = await priceDelivery(db, { restaurant, customer: [input.lat, input.lng], sharePercent: settings.sharePercent });
  return q.ok
    ? { modeEnabled: true, available: true, priceSom: q.priceSom, taxiBackup: settings.taxiBackup }
    : { modeEnabled: true, available: false, reason: q.reason, taxiBackup: settings.taxiBackup };
}

/** Price/availability preview without creating anything. Same validation the order creation runs. */
export async function quoteCheckout(input: z.infer<typeof quoteRequestSchema> & { custom?: readonly CustomLine[] | undefined }, opts: { isTest?: boolean } = {}): Promise<QuoteResponse> {
  const r = await validateCheckout(db, input);
  const pricing = publicPricing(await loadFeeConfig(db)); // lets the app show the same prices locally while the customer edits the cart
  if (!r.ok) return { ok: false, issues: r.issues, lines: r.lines, totalSom: r.totalSom, baseTotalSom: r.fee.baseTotalSom, pricing };
  const courier = await buildCourierQuote(input, r.restaurant);
  const fare = await publicFare(db, r.restaurant, input);
  const nearby = await nearbyOf(r.restaurant, input);
  const cardTotalSom = courier.modeEnabled && courier.available && !fare?.ok ? r.totalSom + courier.priceSom : r.totalSom + (fare?.ok && fare.onCard ? fare.som : 0);
  return {
    ok: true, lines: r.lines, totalSom: r.totalSom, baseTotalSom: r.fee.baseTotalSom, pricing,
    paymentOptions: await paymentOptions({ restaurantId: input.restaurantId, totalSom: r.totalSom, cardTotalSom, isTest: opts.isTest ?? false }),
    estimatedPrepMinutes: r.restaurant.defaultPrepMinutes, walkingAvailable: walkingOffered(r.restaurant, nearby),
    pickupAvailable: pickupAvailable(r.restaurant, await pickupOpen(db)), pickupAddress: r.restaurant.pickupAddress?.trim() || null,
    pickupPoint: r.restaurant.pickupLat !== null && r.restaurant.pickupLng !== null ? { lat: r.restaurant.pickupLat, lng: r.restaurant.pickupLng } : null,
    courier, nearby,
    fare,
  };
}

/** The only place the customer identity enters: the owner must come from verified initData (Telegram id) or a server-side guest session (customer id), never from the request. */
export function toPlaceOrderInput(
  owner: string | { customerId: string }, customerName: string | undefined,
  /** addressText is omitted only for a pickup order. */
  resolved: { phone: string; addressText?: string | undefined; lat?: number | null; lng?: number | null },
  req: Pick<z.infer<typeof checkoutRequestSchema>, 'checkoutKey' | 'restaurantId' | 'items' | 'expectedTotalSom' | 'expectedUnitPrices'> & {
    taxiCompanyId?: string | undefined; paymentMethod?: 'CARD' | 'CASH' | undefined;
    deliveryPreference?: 'TAXI' | 'WALK_OK' | 'PICKUP' | 'COURIER' | undefined;
    expectedDeliveryFeeSom?: number | undefined; deliveryFeeOnCard?: boolean | undefined;
  },
  paymentMode: 'MOCK' | 'REAL',
): PlaceOrderInput {
  const pickup = req.deliveryPreference === 'PICKUP'; // no address, no map point, no taxi
  const courier = req.deliveryPreference === 'COURIER';
  return {
    restaurantId: req.restaurantId, ...(typeof owner === 'string' ? { telegramUserId: owner } : { customerId: owner.customerId }), ...(customerName ? { customerName } : {}), phone: resolved.phone,
    ...(!pickup && resolved.addressText !== undefined ? { addressText: resolved.addressText } : {}),
    ...(!pickup && resolved.lat != null && resolved.lng != null ? { deliveryLat: resolved.lat, deliveryLng: resolved.lng } : {}),
    checkoutKey: req.checkoutKey, createdViaBot: true, paymentMode, paymentMethod: req.paymentMethod ?? 'CARD', ...(req.deliveryPreference ? { deliveryPreference: req.deliveryPreference } : {}), items: req.items, expectedTotalSom: req.expectedTotalSom,
    ...(req.expectedDeliveryFeeSom !== undefined ? { expectedDeliveryFeeSom: req.expectedDeliveryFeeSom } : {}),
    ...(req.deliveryFeeOnCard ? { deliveryFeeOnCard: true } : {}),
    ...(pickup || courier ? {} : req.taxiCompanyId ? { taxiCompanyId: req.taxiCompanyId } : { autoTaxi: true }),
    ...(req.expectedUnitPrices ? { expectedUnitPrices: req.expectedUnitPrices } : {}),
  };
}
