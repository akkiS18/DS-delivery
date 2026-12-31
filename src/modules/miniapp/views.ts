import { ORDER_REPLACED } from '../orders/cancel-event.js';
import { ADDRESS_CHANGED } from '../courier/address-event.js';
import { doorSom } from '../courier/door-fare.js';
import { COURIER_FOR_OLD_APP, oldAppStage } from '../courier/old-app.js';
import { WHOLE_REFUND } from '../refunds/workflow.js';
import { shortageSelect, shortageView } from '../order-shortage/state.js';
import { effectiveTotalSom } from '../order-shortage/state.js';
import type { Prisma, RestaurantKind } from '@prisma/client';
import { reorderLines } from './reorder.js';
import { db } from '../../lib/db.js';
import { customerWhere, type CustomerOwner } from '../../lib/customer-owner.js';
import { isPaymentCleared } from '../payment/status.js';
import { payeeNumber } from '../payment/requisites.js';
import { loadFeeConfig } from '../pricing/config.js';
import { publicPricing } from '../pricing/fee.js';
import { headlineSize } from '../promotions/rules.js';
import { openState } from '../restaurant-operations/hours.js';
import { customerSale, nextChangeInSeconds, SALE_SELECT, saleClock, saleState } from '../restaurant-catalog/sale-hours.js';
import { prepClock } from '../restaurant-orders/service.js';
import { eligibleCompanyWhere } from '../taxi/assignment.js';
import { PUBLIC_CARRIER_NAME, publicCarrierName } from '../taxi/public-name.js';
import { taxiStage, type TaxiStage } from '../taxi/workflow.js';
import { ratingWindow, realOrdersOnly } from '../ratings/service.js';
import { latestReview, publicRatings } from '../ratings/reviews.js';
import { ORDER_PREFS_KEY, orderRestaurants, parseOrderPrefs, PROBLEM_WINDOW_DAYS, type OrderOutcome, type RestaurantSignals } from './restaurant-order.js';
import { getLiveLocation, LIVE_STALE_MS } from '../courier/live-location.js';
import { pauseOpensNext } from '../restaurant-operations/pause.js';
import { courierPhotoUrl } from '../courier/photos.js';
import { customerCloseReason } from '../restaurant/close-reason.js';

/** What the Mini App is allowed to see. Built from real backend rows only; nothing here is demo data. */

// ------------------------------------------------------------------------------------------------ restaurants and menu
const cardSelect = { id: true, slug: true, name: true, kind: true, isPaused: true, pausedUntil: true, pauseReason: true, workingHours: true, timezone: true, defaultPrepMinutes: true, pickupLat: true, pickupLng: true, image: { select: { version: true } }, logo: { select: { version: true } }, cover: { select: { version: true } } } as const;
type CardRow = { id: string; slug: string; name: string; kind: RestaurantKind; isPaused: boolean; pausedUntil: Date | null; pauseReason: string | null; workingHours: Prisma.JsonValue | null; timezone: string; defaultPrepMinutes: number; pickupLat: number | null; pickupLng: number | null; image: { version: number } | null; logo?: { version: number } | null; cover?: { version: number } | null };

/** The restaurant card the app shows (open state computed now, rating if there is one). */
async function toCards(rows: CardRow[], now: Date) {
  const ratings = await publicRatings(rows.map(r => r.id));
  return rows.map(r => {
    const hours = openState(r, now);
    const isOpen = !r.isPaused && hours.open;
    return {
      id: r.id, slug: r.slug, name: r.name, kind: r.kind, isOpen,
      closedReason: isOpen ? null : r.isPaused ? 'PAUSED' : 'HOURS',
      opensNext: r.isPaused ? pauseOpensNext(r, now) : !hours.open ? hours.opensNext : null, pauseReason: r.isPaused ? r.pauseReason : null,
      closesAt: isOpen && hours.open ? hours.closesAt : null,
      prepMinutes: r.defaultPrepMinutes,
      imageUrl: restaurantImageUrl(r.id, r.image?.version, r.logo?.version, r.cover?.version),
      rating: ratings.get(r.id) ?? null,
    };
  });
}

/** Cards for these restaurants (only active ones), in no particular order. */
export async function restaurantCards(ids: string[], now = new Date()) {
  const rows = await db.restaurant.findMany({ where: { isActive: true, id: { in: ids } }, select: cardSelect });
  return toCards(rows, now);
}

/** What the list order is decided on: each restaurant's recent real orders, and when its app last spoke to the server. */
async function restaurantSignals(ids: string[], now: Date): Promise<Map<string, RestaurantSignals>> {
  const [orders, seen] = await Promise.all([
    db.order.findMany({
      where: { restaurantId: { in: ids }, createdAt: { gte: new Date(now.getTime() - PROBLEM_WINDOW_DAYS * 86_400_000) }, isDemo: false, ...realOrdersOnly() },
      orderBy: { createdAt: 'desc' }, take: 5000,
      select: { restaurantId: true, createdAt: true, status: true, cancelReason: true, payment: { select: { method: true } } },
    }),
    db.restaurantSession.groupBy({ by: ['restaurantId'], where: { restaurantId: { in: ids } }, _max: { lastSeenAt: true } }),
  ]);
  const seenAt = new Map(seen.map(s => [s.restaurantId, s._max.lastSeenAt]));
  const outcomes = new Map<string, OrderOutcome[]>(ids.map(id => [id, []]));
  for (const o of orders) outcomes.get(o.restaurantId)!.push({ at: o.createdAt, status: o.status, cancelReason: o.cancelReason, cash: o.payment?.method === 'CASH' });
  return new Map(ids.map(id => [id, { outcomes: outcomes.get(id)!, lastSeenAt: seenAt.get(id) ?? null }]));
}

export async function listRestaurants(search: string | undefined, now = new Date()) {
  const rows = await db.restaurant.findMany({
    where: { isActive: true, ...(search ? { name: { contains: search, mode: 'insensitive' as const } } : {}) },
    orderBy: { name: 'asc' }, take: 100, select: cardSelect,
  });
  const [signals, prefs] = await Promise.all([
    restaurantSignals(rows.map(r => r.id), now),
    db.platformSetting.findUnique({ where: { key: ORDER_PREFS_KEY }, select: { value: true } }),
  ]);
  return toCards(orderRestaurants(rows, signals, now, parseOrderPrefs(prefs?.value)), now);
}

/** Relative URL of the restaurant's photo (public, cache-busted by version), or null when it has none. */
/**
 * Which picture each frame gets for a restaurant WITH a logo (src/modules/restaurant/image.ts pickPicture). The answers are cached as immutable
 * for 30 days, so whenever that choice changes this number must go up, or phones keep showing the old picture (2026-11-22: release e20239749be3
 * sent the icon picture to home cards, d165eb25325c the logo card under the same URL, and phones kept the icons).
 */
export const LOGO_LAYOUT = 2;
/** `logoVersion` and `coverVersion` (optional logo/cover next to the picture) are part of ?v= so updates show at once in hard-cached frames. */
export const restaurantImageUrl = (id: string, version: number | undefined, logoVersion?: number, coverVersion?: number): string | null =>
  (version === undefined ? null : `/api/v1/miniapp/restaurants/${id}/image?v=${version}${logoVersion === undefined ? '' : `.${logoVersion}.L${LOGO_LAYOUT}`}${coverVersion === undefined ? '' : `.c${coverVersion}`}`);

export async function restaurantMenu(idOrSlug: string, now = new Date()) {
  const r = await db.restaurant.findFirst({
    where: { isActive: true, OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
    select: { id: true, slug: true, name: true, kind: true, isPaused: true, pausedUntil: true, pauseReason: true, workingHours: true, timezone: true, defaultPrepMinutes: true, reservationsEnabled: true, reservationDepositSom: true, image: { select: { version: true } }, logo: { select: { version: true } }, cover: { select: { version: true } } },
  });
  if (!r) return null;
  const [categories, products] = await Promise.all([
    db.category.findMany({ where: { restaurantId: r.id }, orderBy: [{ position: 'asc' }, { name: 'asc' }], select: { id: true, name: true, image: { select: { version: true } } } }),
    db.product.findMany({
      where: { restaurantId: r.id, archivedAt: null }, orderBy: [{ position: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, description: true, priceSom: true, oldPriceSom: true, soldByWeight: true, minGrams: true, ...SALE_SELECT, categoryId: true, imageUrl: true, isPackaging: true, packagingProductId: true, packagingCapacity: true, packagingBaseId: true, image: { select: { version: true } } },
    }),
  ]);
  // Packaging ("soboy idishi") is not a menu item: each dish that has it says so, and the server adds it at checkout (one per unit, or by size).
  const packaging = menuPackaging(products);
  const promotions = await db.promotion.findMany({
    where: { restaurantId: r.id, isActive: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, title: true, kind: true, maxFreePerOrder: true, products: { select: { productId: true } } },
  });
  const hours = openState(r, now);
  const isOpen = !r.isPaused && hours.open;
  // Per-dish sale hours: `isAvailable` is what can be ordered NOW (an installed older app greys the dish with "Mavjud emas"); saleNote/saleNext say why and when.
  const clock = saleClock(r, now);
  const sale = new Map(products.map(p => [p.id, saleState(p, clock)]));
  return {
    restaurant: { id: r.id, slug: r.slug, name: r.name, kind: r.kind, isOpen, closedReason: isOpen ? null : r.isPaused ? 'PAUSED' : 'HOURS', opensNext: r.isPaused ? pauseOpensNext(r, now) : !hours.open ? hours.opensNext : null, pauseReason: r.isPaused ? r.pauseReason : null, closesAt: isOpen && hours.open ? hours.closesAt : null, prepMinutes: r.defaultPrepMinutes, imageUrl: restaurantImageUrl(r.id, r.image?.version, r.logo?.version, r.cover?.version), rating: (await publicRatings([r.id])).get(r.id) ?? null, latestReview: await latestReview(r.id),
      // Table reservations: present only while the restaurant takes them (the deposit is what the customer pays to the restaurant's card).
      reservation: r.reservationsEnabled ? { depositSom: r.reservationDepositSom } : null },
    categories: categories.map(({ image, ...c }) => ({ ...c, imageUrl: image ? `/api/v1/miniapp/categories/${c.id}/image?v=${image.version}` : null })),
    products: products.filter(p => !p.isPackaging).map(({ image, isPackaging, packagingProductId, archivedAt, saleHours, saleOverride, saleOverrideUntil, soldByWeight, minGrams, ...p }) => ({
      ...(image ? { ...p, imageUrl: `/api/v1/miniapp/products/${p.id}/image?v=${image.version}` } : p),
      isAvailable: sale.get(p.id)!.onSale, ...customerSale(sale.get(p.id)!, now),
      packaging: packagingProductId ? packaging(packagingProductId) : null,
      // Sold by weight: priceSom is the price of 1 kg. An older app ignores this and sells the kilogram.
      ...(soldByWeight ? { weight: { minGrams } } : {}),
    })),
    /** The app loads the menu again after this many seconds (a dish starts or ends). null = nothing changes by itself. */
    nextChangeInSeconds: nextChangeInSeconds([...sale.values()], now),
    // 1+1 offers that are on now: of every two units of these products the cheaper is free (the app mirrors it; the server decides at checkout).
    promotions: promotions.map(x => ({ id: x.id, title: x.title, kind: x.kind, maxFreePerOrder: x.maxFreePerOrder, productIds: x.products.map(pp => pp.productId) })),
    // The service fee is part of the customer's dish prices: the app reproduces them locally from this (the server re-prices at checkout).
    // `priceSom` stays the restaurant's own menu price.
    pricing: publicPricing(await loadFeeConfig()),
  };
}

/**
 * What a dish says about its packaging, by the base packaging it links to. `id` is always the base (the app groups dishes by it); name and
 * price are the base's while it is on sale, else its smallest size's (what an app built before sizes charges per dish unit). `sizes` is
 * present only when the packaging is sold by capacity (Bobosher, 2026-11-28): the app then picks containers with the same rule as the server.
 * Null when nothing of it is on sale.
 */
export function menuPackaging(products: Array<{ id: string; name: string; priceSom: number; isAvailable: boolean; isPackaging: boolean; packagingCapacity: number | null; packagingBaseId: string | null; image?: { version: number } | null }>) {
  const onSale = products.filter(p => p.isPackaging && p.isAvailable);
  return (base: string): { id: string; name: string; priceSom: number; sizes?: Array<{ id: string; name: string; priceSom: number; capacity: number; imageUrl: string | null }> } | null => {
    const family = onSale.filter(p => p.id === base || p.packagingBaseId === base);
    // imageUrl: the container's icon (the cart shows it next to the line), null when it has none.
    const sizes = family.map(p => ({ id: p.id, name: p.name, priceSom: p.priceSom, capacity: p.packagingCapacity ?? 1, imageUrl: p.image ? `/api/v1/miniapp/products/${p.id}/image?v=${p.image.version}` : null }));
    const head = headlineSize(base, sizes);
    if (!head) return null;
    return { id: base, name: head.name, priceSom: head.priceSom, ...(sizes.some(x => x.capacity > 1) ? { sizes } : {}) };
  };
}

/** Taxi services the customer may pick at checkout: the ones that can be booked right now (active and reachable). Shown as "Kuryer", never by company name. */
export async function listTaxiOptions() {
  const rows = await db.taxiCompany.findMany({ where: eligibleCompanyWhere(), orderBy: [{ name: 'asc' }, { id: 'asc' }], select: { id: true } });
  return rows.map((r, i) => ({ id: r.id, name: publicCarrierName(i, rows.length) }));
}

// ------------------------------------------------------------------------------------------------ the customer's own orders
export type CustomerStage =
  | 'PAYMENT_PENDING' | 'PAYMENT_CHECKING' | 'PREPARING' | 'READY' | 'SELF_DELIVERY' | 'PICKUP_READY'
  | 'COURIER_SEARCHING' | 'COURIER_ASSIGNED' | 'COURIER_ON_WAY'
  | 'TAXI_REQUESTED' | 'TAXI_ACCEPTED' | 'TAXI_SENT'
  | 'DELIVERED' | 'CANCELLATION_REQUESTED' | 'CANCELLED' | 'EXPIRED' | 'NEEDS_HELP';

/** One honest stage per order for the tracking screen, derived only from the real order, courier delivery and taxi dispatch state. */
export function customerStage(
  status: string, paymentStatus: string | null, taxi: TaxiStage | null, now = new Date(),
  selfDelivery = false, pickup = false, courierStatus: string | null = null,
): CustomerStage {
  void now;
  switch (status) {
    case 'COMPLETED': return 'DELIVERED';
    case 'CANCELLED': case 'CUSTOMER_CANCELLED': case 'RESTAURANT_REJECTED': return 'CANCELLED';
    case 'PAYMENT_EXPIRED': case 'RESTAURANT_EXPIRED': return 'EXPIRED';
    case 'FAILED': return 'NEEDS_HELP';
    case 'CANCELLATION_REQUESTED': return 'CANCELLATION_REQUESTED';
    case 'PAYMENT_PENDING': case 'WAITING_RESTAURANT': case 'WAITING_CUSTOMER_CONSENT': return 'PAYMENT_PENDING';
    case 'PAYMENT_MATCHED_UNVERIFIED': return 'PAYMENT_CHECKING';
    case 'PAYMENT_CONFIRMED': case 'ACCEPTED': return 'PREPARING';
    case 'PREPARING': case 'READY': {
      // Walking delivery: the restaurant itself brings the order (it never has a taxi).
      if (status === 'READY' && selfDelivery) return 'SELF_DELIVERY';
      // Pickup: ready and waiting at the restaurant for the customer (it never has a taxi).
      if (pickup) return status === 'READY' ? 'PICKUP_READY' : 'PREPARING';
      if (courierStatus && courierStatus !== 'FALLBACK_TAXI' && courierStatus !== 'CANCELLED') {
        if (courierStatus === 'PICKED_UP') return 'COURIER_ON_WAY';
        if (courierStatus === 'DELIVERED') return 'DELIVERED';
        if (courierStatus === 'NO_SHOW') return 'NEEDS_HELP';
        // K8: the courier vanished with the food and no new search was started: the operator calls the customer.
        if (courierStatus === 'LOST') return 'NEEDS_HELP';
        if (status === 'READY') {
          if (courierStatus === 'ASSIGNED') return 'COURIER_ASSIGNED';
          if (courierStatus === 'SEARCHING' || courierStatus === 'OFFERED') return 'COURIER_SEARCHING';
        }
        if (status === 'PREPARING') return 'PREPARING';
      }
      if (taxi === 'NEEDS_HELP') return 'NEEDS_HELP';
      if (taxi === 'DISPATCHED') return 'TAXI_SENT';
      if (taxi === 'ACCEPTED') return 'TAXI_ACCEPTED';
      if (taxi === 'REQUESTED') return 'TAXI_REQUESTED';
      return status === 'READY' ? 'READY' : 'PREPARING';
    }
    default: return isPaymentCleared(paymentStatus) ? 'PREPARING' : 'PAYMENT_PENDING';
  }
}

const orderInclude = {
  restaurant: { select: { id: true, name: true, kind: true, defaultPrepMinutes: true, pickupPhone: true, pickupAddress: true, pickupLat: true, pickupLng: true, image: { select: { version: true } }, logo: { select: { version: true } }, cover: { select: { version: true } } } },
  taxiCompany: { select: { id: true } },
  items: { where: { supersededAt: null }, select: { id: true, productId: true, name: true, unitSom: true, quantity: true, subtotalSom: true, grams: true, askedSom: true, product: { select: { isPackaging: true, imageUrl: true, image: { select: { version: true } } } } } },
  // number: the approved payee number the customer is shown (payeeNumber() needs it; without it the screen says "not configured").
  payment: { include: { card: { select: { last4: true, isTest: true, number: true, holderName: true } } } },
  taxiDispatches: { orderBy: { attemptNo: 'desc' as const }, take: 1, select: { status: true, deliveredAt: true, arrivedAt: true } },
  courierDeliveries: {
    orderBy: { createdAt: 'desc' as const },
    take: 1,
    select: {
      status: true, feeCashSom: true, arrivedAt: true, deliveredAt: true,
      courier: {
        select: {
          id: true, name: true, phone: true, transport: true,
          vehicleModel: true, vehicleColor: true, vehiclePlate: true,
          lastLat: true, lastLng: true, lastLocationAt: true,
          photos: { select: { kind: true, version: true } },
        },
      },
    },
  },
  refundRequests: { where: WHOLE_REFUND, orderBy: { number: 'desc' as const }, take: 1, select: { status: true, receiptKey: true } },
  shortages: { ...shortageSelect, select: { ...shortageSelect.select, topUpPayment: { select: { status: true, amountTiyin: true, isTest: true, expiresAt: true, assignedAt: true, card: { select: { last4: true, isTest: true, number: true, holderName: true } } } } } },
  rating: { select: { stars: true, reasons: true, note: true } },
  events: { where: { action: { in: [ADDRESS_CHANGED, COURIER_FOR_OLD_APP] as string[] } }, orderBy: { createdAt: 'desc' as const }, select: { action: true, createdAt: true, details: true } },
} as const;

const OPEN_REFUND = ['REQUESTED', 'APPROVED', 'SENT', 'DISPUTED'];
/** K8: how long after the reported delivery the customer may still say "Yo'q, olmadim". */
export const NOT_RECEIVED_WINDOW_MS = 3 * 3_600_000;

/** Loads an order only if it belongs to this customer (Telegram user or guest session) (anyone else's id is simply "not found"). */
export async function loadCustomerOrder(owner: CustomerOwner, orderId: string) {
  return db.order.findFirst({ where: { id: orderId, createdViaBot: true, customer: customerWhere(owner) }, include: orderInclude });
}
export type CustomerOrderRow = NonNullable<Awaited<ReturnType<typeof loadCustomerOrder>>>;

/**
 * Owner decision 2026-10-27: the customer is never told a preparation time (no countdown, no "ready in N minutes", no "being determined").
 * The field keeps its shape so older apps still parse it; chosenMinutes is 0, not null, so an older screen does not show its "aniqlanmoqda" banner.
 */
export function customerPrep(o: CustomerOrderRow, now: Date) {
  const clock = prepClock({
    status: o.status, preparingStartedAt: o.preparingStartedAt, prepMinutes: o.prepMinutes, estimatedPrepMinutes: o.estimatedPrepMinutes,
    readyAt: o.readyAt, prepChosenMinutes: o.prepChosenMinutes, restaurant: o.restaurant,
  }, now);
  return { ...clock, minutes: 0, estimatedReadyAt: null, chosenMinutes: 0, remainingSeconds: null, overdueMinutes: 0, isOverdue: false };
}

/** Where and how much to pay, once a card is allocated (null before that). Shared by orders and table reservations. */
export function paymentInstructionsOf(pay: { status: string; expiresAt: Date | null; assignedAt: Date | null; card: { last4: string; isTest: boolean; number: string | null; holderName: string | null } | null } | null | undefined): unknown {
  // "Shirin" mode: the restaurant checks the money itself - the same card block, but no payment window (no expiry, no countdown) and manualCheck=true.
  const manualCheck = pay?.status === 'RESTAURANT_CHECK';
  if ((pay?.status !== 'AWAITING' && !manualCheck) || !pay.card) return null;
  const requisite = pay.card.isTest ? null : payeeNumber(pay.card);
  return {
    cardLast4: pay.card.last4, isTest: pay.card.isTest,
    // The payee number is the approved Card.number (or the legacy operator configuration); if neither exists the customer is told NOT to pay.
    cardNumber: requisite, recipientUnavailable: !pay.card.isTest && !requisite,
    // The name on the card, so the customer can check they are paying the right person (legacy cards have none: the app shows the restaurant name).
    cardHolder: pay.card.holderName ?? null,
    expiresAt: manualCheck ? null : pay.expiresAt?.toISOString() ?? null,
    manualCheck,
    // The length of the payment window, so the screen can say "within N minutes" (it counts down to expiresAt on the server's clock).
    windowSeconds: !manualCheck && pay.expiresAt && pay.assignedAt ? Math.max(1, Math.round((pay.expiresAt.getTime() - pay.assignedAt.getTime()) / 1000)) : null,
  };
}

/** LINE_5000 = charged 5 000 on top of the items; LINE_FREE_5000 = the same line shown crossed out and not charged. */
export function platformLineOf(ruleCode: string | null, serviceFeeSom: number | null): { chargedSom: number; waivedSom: number } | null {
  const m = ruleCode ? /^LINE(_FREE)?_(\d{4,5})$/.exec(ruleCode) : null;
  if (!m) return null;
  const som = Number(m[2]);
  return m[1] ? { chargedSom: 0, waivedSom: som } : { chargedSom: serviceFeeSom ?? som, waivedSom: 0 };
}

/** The dish's own photo (public, cache-busted by version), or its external picture; null = none, or the dish was deleted since. */
const itemImageUrl = (i: { productId: string | null; product?: { imageUrl: string | null; image: { version: number } | null } | null }): string | null =>
  (i.product?.image && i.productId ? `/api/v1/miniapp/products/${i.productId}/image?v=${i.product.image.version}` : i.product?.imageUrl ?? null);
const pointOf = (lat: number | null | undefined, lng: number | null | undefined): { lat: number; lng: number } | null => (lat != null && lng != null ? { lat, lng } : null);
/** Stages in which the food travels to the customer: the order screen draws the way from the restaurant to the door. */
const ON_THE_WAY: ReadonlySet<CustomerStage> = new Set(['SELF_DELIVERY', 'COURIER_ON_WAY', 'TAXI_SENT']);

export function customerOrderView(o: CustomerOrderRow, now = new Date()) {
  const pay = o.payment;
  const taxi = o.taxiDispatches[0];
  const taxiSt = taxi ? taxiStage(taxi.status) : null;
  const courierRow = o.courierDeliveries[0] ?? null;
  const courierActive = courierRow && courierRow.status !== 'FALLBACK_TAXI' ? courierRow : null;
  const courierAssigned = courierActive !== null && ['ASSIGNED', 'PICKED_UP', 'DELIVERED', 'NO_SHOW'].includes(courierActive.status);
  const pickup = o.deliveryMode === 'PICKUP';
  // The customer's app cannot show a courier (courier/old-app.ts): the same order in the taxi's words, with the way still paid at the door.
  const oldApp = o.deliveryMode === 'COURIER' && (o.events ?? []).some(e => e.action === COURIER_FOR_OLD_APP);
  const deliveryMode = oldApp ? 'TAXI' : o.deliveryMode;
  const realStage = customerStage(o.status, pay?.status ?? null, taxiSt, now, o.deliveryMode === 'SELF', pickup, courierActive?.status ?? null);
  const stage: CustomerStage = oldApp ? oldAppStage(realStage) : realStage;
  const deliveredAt = taxi?.deliveredAt ?? o.courierDeliveredAt ?? courierActive?.deliveredAt ?? o.selfDeliveredAt ?? o.pickedUpAt ?? null;
  const refund = o.refundRequests[0] ?? null;
  const openRefund = refund !== null && OPEN_REFUND.includes(refund.status);
  const cash = pay?.method === 'CASH';
  // Reported by a person (the taxi operator or the DS courier), and only while that delivery is still going on.
  const arrived = (stage === 'TAXI_SENT' && Boolean(taxi?.arrivedAt)) || (realStage === 'COURIER_ON_WAY' && courierAssigned && Boolean(courierActive?.arrivedAt));
  const isCourier = deliveryMode === 'COURIER';
  const deliveryFeeSom = isCourier ? (o.courierFeeSom ?? null) : null;
  // The km tariff's price, paid to the driver. An order the restaurant may still bring on foot has no price of the way until a driver is called.
  const taxiFeeSom = deliveryMode === 'TAXI' && (o.deliveryPreference !== 'WALK_OK' || taxi) ? (o.courierDeliveries.length > 0 && o.taxiFareSom !== null ? o.courierFeeSom : null) ?? o.taxiFareSom : null;
  // The restaurant's one-tap "Qabul qildim" (prepChosenMinutes) is its acceptance of a paid card order; for cash it is the cash accept.
  // Owner decision 2026-10-31: the customer can cancel only until the restaurant accepted; afterwards a serious reason is a phone call (no button).
  const accepted = cash ? pay?.status === 'CASH_ACCEPTED' : o.prepChosenMinutes !== null;
  const awaitingRestaurant = !cash && ['PAYMENT_CONFIRMED', 'PREPARING'].includes(o.status) && !accepted;
  // A dish ran out and the customer was asked: "cancel" is one of the two answers, whatever was accepted (an app without that screen has only this button).
  const asked = o.shortages.some(s => s.status === 'ASKED');
  const topUp = o.shortages.find(s => s.status === 'PAYING')?.topUpPayment ?? null;
  const cancel: 'UNPAID' | 'REFUND_REQUEST' | null = openRefund || topUp ? null
    : asked && o.status !== 'PAYMENT_PENDING' ? 'REFUND_REQUEST'
    : o.status === 'PAYMENT_PENDING' ? 'UNPAID'
    : cash ? null
    : !accepted && ['PAYMENT_MATCHED_UNVERIFIED', 'PAYMENT_CONFIRMED', 'PREPARING'].includes(o.status) ? 'REFUND_REQUEST' : null;

  // Rating the food: offered on the delivered order's card for 24 h after the delivery (nothing is asked at "Ha, oldim").
  const rate = ratingWindow({ stage, deliveredAt, receivedAt: o.customerReceivedAt, completedAt: o.updatedAt }, now);

  const instructions = paymentInstructionsOf(pay);
  return {
    serverNow: now.toISOString(),
    id: o.id, code: o.code, status: o.status, stage,
    /** Why the restaurant refused / cancelled it (a code the app translates); null = not closed by the restaurant. */
    closeReason: customerCloseReason(o),
    createdAt: o.createdAt.toISOString(),
    restaurantId: o.restaurant.id,
    /** What "Shu buyurtmani takrorlash" puts back in the basket. */
    reorder: reorderLines(o.items),
    restaurantName: o.restaurant.name,
    /** RESTAURANT or SHOP: which words the app uses. */
    restaurantKind: o.restaurant.kind,
    /** The restaurant's photo (round logo on the order screen); null = none. */
    restaurantImageUrl: restaurantImageUrl(o.restaurant.id, o.restaurant.image?.version, o.restaurant.logo?.version, o.restaurant.cover?.version),
    /** The restaurant's own number, shown where the customer must contact it (a payment that cannot be matched automatically). */
    restaurantPhone: o.restaurant.pickupPhone ?? null,
    items: o.items.map(({ product, ...i }) => ({ ...i, packaging: product?.isPackaging ?? false, imageUrl: itemImageUrl({ productId: i.productId, product }) })),
    // Food and delivery are separate. Taxi delivery is priced by the taxi service; DS courier delivery has a frozen zone price.
    foodTotalSom: effectiveTotalSom(o),
    /** "Bitta taom tugagan": the question, the customer's answer and, while the difference is being paid, where to pay it. */
    shortage: (() => {
      const s = shortageView(o.shortages);
      return s && { ...s, payment: topUp && { status: topUp.status, amountSom: Number(topUp.amountTiyin / 100n), queued: topUp.status === 'QUEUED', instructions: paymentInstructionsOf(topUp) } };
    })(),
    /** The separate "Platforma xizmati" line (LINE fee mode): what was charged on top of the items, or what was crossed out as a discount. null for every other order. */
    platformLine: platformLineOf(o.feeRuleCode ?? null, o.serviceFeeSom ?? null),
    /** Menu value of the free units given by a 1+1 promotion (the lines priced 0 above); 0 = none. */
    promoDiscountSom: o.promoDiscountSom,
    // onCardSom = the way was paid by card with the food; doorSom = what is still handed over at the door (a changed address). Both absent otherwise.
    delivery: !cash && o.fareOnCardSom !== null && (deliveryFeeSom ?? taxiFeeSom) !== null
      ? { feeSom: deliveryFeeSom ?? taxiFeeSom, note: isCourier ? 'DS_COURIER' as const : 'TAXI_TARIFF' as const,
        payAtDoor: doorSom(o, (deliveryFeeSom ?? taxiFeeSom)!) > 0, onCardSom: o.fareOnCardSom, doorSom: doorSom(o, (deliveryFeeSom ?? taxiFeeSom)!) }
      : isCourier && deliveryFeeSom !== null
      ? { feeSom: deliveryFeeSom, note: 'DS_COURIER' as const, payAtDoor: o.taxiFareSom !== null || (!cash && (courierActive?.feeCashSom ?? 0) > 0) }
      : { feeSom: taxiFeeSom, note: 'TAXI_TARIFF' as const, ...(taxiFeeSom !== null ? { payAtDoor: true } : {}) },
    address: o.addressText, phone: o.phoneSnapshot,
    /** The courier was called to another place: the old price of the way, so the customer sees what changed. null = never changed. */
    addressChange: (() => {
      const e = o.events?.find(x => x.action === ADDRESS_CHANGED);
      const from = (e?.details as { from?: { som?: number | null } } | null | undefined)?.from;
      return e ? { at: e.createdAt.toISOString(), oldFeeSom: from?.som ?? null } : null;
    })(),
    isTest: o.paymentIsTest,
    payment: pay && {
      status: pay.status, amountSom: Number(pay.amountTiyin / 100n), mode: pay.isTest ? 'MOCK' as const : 'REAL' as const,
      queued: pay.status === 'QUEUED', instructions,
      method: cash ? 'CASH' as const : 'CARD' as const,
      // Cash on delivery: nothing is paid in the app; the customer hands food (+ fixed courier fee if DS Kuryer) at the door. acceptBy = the restaurant's answer deadline.
      cash: cash ? {
        dueSom: o.totalSom + (deliveryFeeSom ?? 0),
        foodSom: o.totalSom,
        deliveryFeeSom: deliveryFeeSom ?? 0,
        accepted: pay.status === 'CASH_ACCEPTED',
        acceptBy: pay.status === 'CASH_PENDING' ? pay.expiresAt?.toISOString() ?? null : null,
      } : null,
    },
    prep: customerPrep(o, now),
    readyAt: o.readyAt?.toISOString() ?? null,
    // arrivedAt: the taxi operator pressed "Mijoz oldiga yetib keldi". Never derived from the dispatch itself.
    taxi: taxi ? { stage: taxiSt, companyName: PUBLIC_CARRIER_NAME, arrivedAt: taxi.arrivedAt?.toISOString() ?? null } : null,
    /** Restaurant and door on the map while the food is on its way (two fixed points, not a live position); null otherwise. */
    mapPoints: ON_THE_WAY.has(stage) ? { restaurant: pointOf(o.restaurant.pickupLat, o.restaurant.pickupLng), customer: pointOf(o.deliveryLat, o.deliveryLng) } : null,
    courier: (() => {
      if (!courierActive) return null;
      const c = courierAssigned ? courierActive.courier : null;
      const inTransit = ['ASSIGNED', 'PICKED_UP'].includes(courierActive.status);
      const ramLive = inTransit && c ? getLiveLocation(c.id, now.getTime()) : null;
      const dbFresh = !ramLive && inTransit && c && c.lastLat != null && c.lastLng != null && c.lastLocationAt && (now.getTime() - c.lastLocationAt.getTime() <= LIVE_STALE_MS)
        ? { lat: c.lastLat, lng: c.lastLng, heading: null as number | null, updatedAt: c.lastLocationAt.toISOString() }
        : null;
      const live = ramLive ?? dbFresh;
      const driverVer = c?.photos.find(p => p.kind === 'DRIVER')?.version;
      const vehicleVer = c?.photos.find(p => p.kind === 'VEHICLE')?.version;
      return {
        status: courierActive.status,
        name: c?.name ?? null,
        phone: c?.phone ?? null,
        transport: c?.transport ?? null,
        vehicleModel: c?.vehicleModel ?? null,
        vehicleColor: c?.vehicleColor ?? null,
        vehiclePlate: c?.vehiclePlate ?? null,
        driverPhotoUrl: c ? courierPhotoUrl(c.id, 'driver', driverVer) : null,
        vehiclePhotoUrl: c ? courierPhotoUrl(c.id, 'vehicle', vehicleVer) : null,
        arrivedAt: courierAssigned ? (courierActive.arrivedAt?.toISOString() ?? null) : null,
        live,
        mapPoints: inTransit ? {
          restaurant: o.restaurant.pickupLat != null && o.restaurant.pickupLng != null ? { lat: o.restaurant.pickupLat, lng: o.restaurant.pickupLng } : null,
          customer: o.deliveryLat != null && o.deliveryLng != null ? { lat: o.deliveryLat, lng: o.deliveryLng } : null,
        } : null,
      };
    })(),
    // Set once a taxi service is picked (or assigned automatically), before any dispatch exists. The customer sees "Kuryer", not the company.
    taxiCompanyName: o.taxiCompany ? PUBLIC_CARRIER_NAME : null,
    deliveredAt: deliveredAt?.toISOString() ?? null, // the operator-confirmed (taxi), courier-reported, or restaurant-reported (self delivery) time; nothing earlier counts as delivered
    // Walking delivery: what the customer allowed at checkout and what the restaurant decided (TAXI until it presses "Tayyor").
    // PICKUP ("O‘zim olib ketaman") is both: the customer chose it and it is what happens.
    deliveryPreference: o.deliveryPreference === 'WALK_OK' ? 'WALK_OK' as const : o.deliveryPreference === 'COURIER' ? 'COURIER' as const : pickup ? 'PICKUP' as const : 'TAXI' as const,
    deliveryMode: deliveryMode === 'SELF' ? 'SELF' as const : deliveryMode === 'COURIER' ? 'COURIER' as const : pickup ? 'PICKUP' as const : 'TAXI' as const,
    /** Pickup only: where the customer collects the order (the restaurant's own address). */
    pickupAddress: pickup ? o.restaurant.pickupAddress?.trim() || null : null,
    pickupPoint: pickup ? pointOf(o.restaurant.pickupLat, o.restaurant.pickupLng) : null,
    // "Did you receive it?": asked once somebody said the courier is at the door, or that the order was delivered. A signal only: it never changes the order status.
    receivedAt: o.customerReceivedAt?.toISOString() ?? null,
    canConfirmReceived: o.customerReceivedAt === null && (stage === 'DELIVERED' || arrived) && !pickup, // a pickup was handed over in person
    // K8 "Yo'q, olmadim": next to "Ha, oldim" for 3 hours after the delivery was reported; the admins are told at once (a signal only).
    notReceivedAt: o.customerNotReceivedAt?.toISOString() ?? null,
    canReportNotReceived: o.customerReceivedAt === null && o.customerNotReceivedAt === null && stage === 'DELIVERED' && !pickup
      && deliveredAt !== null && now.getTime() - deliveredAt.getTime() <= NOT_RECEIVED_WINDOW_MS,
    // When the payment was confirmed: the app uses it to announce "to‘lov qabul qilindi" once, right after it happens.
    paidAt: o.paymentVerifiedAt?.toISOString() ?? null,
    cancel: { allowed: cancel !== null, kind: cancel },
    /** Paid, but the restaurant has not tapped "Qabul qildim" yet: the screen says so and the customer can still cancel. */
    awaitingRestaurant,
    restaurantAccepted: accepted,
    refund: refund ? { status: refund.status, hasReceipt: refund.receiptKey !== null } : null,
    rating: o.rating ? { stars: o.rating.stars, reasons: o.rating.reasons, note: o.rating.note } : null,
    canRate: rate.canRate,
    rateUntil: rate.canRate ? rate.until?.toISOString() ?? null : null,
  };
}
export type CustomerOrderView = ReturnType<typeof customerOrderView>;

export async function listCustomerOrders(owner: CustomerOwner, limit = 20) {
  const rows = await db.order.findMany({
    // An order whose dishes went on in a new one (cash or pickup instead) is not a second order to the customer.
    where: { createdViaBot: true, customer: customerWhere(owner), events: { none: { action: ORDER_REPLACED } } }, orderBy: { createdAt: 'desc' }, take: limit, include: orderInclude,
  });
  return rows.map(r => {
    const v = customerOrderView(r);
    return { /** A dish ran out: the order waits for this customer's answer (or for the difference). */ needsAnswer: v.shortage?.state === 'ASKED' || v.shortage?.state === 'PAYING', id: v.id, code: v.code, status: v.status, stage: v.stage, createdAt: v.createdAt, restaurantId: r.restaurantId, reorder: reorderLines(r.items), restaurantName: v.restaurantName, restaurantKind: v.restaurantKind, restaurantImageUrl: v.restaurantImageUrl, foodTotalSom: v.foodTotalSom, deliveryFeeSom: v.delivery.feeSom, itemsCount: v.items.reduce((n, i) => n + i.quantity, 0), itemsPreview: v.items.slice(0, 3).map(i => ({ name: i.name, quantity: i.quantity })), itemsMore: Math.max(0, v.items.length - 3), serverNow: v.serverNow, prep: v.prep, taxi: v.taxi, courier: v.courier, method: v.payment?.method ?? 'CARD', deliveryMode: v.deliveryMode, rating: v.rating?.stars ?? null, canRate: v.canRate, rateUntil: v.rateUntil };
  });
}
