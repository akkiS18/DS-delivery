import { WHOLE_REFUND } from '../refunds/workflow.js';
import { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { dateKey, dayStart } from '../admin-payouts/service.js';
import { notifyAdmins } from '../admin-platform/service.js';
import { accrueCommissionTx, type AccrueResult } from '../commission/ledger.js';
import { recordStrikeTx } from '../customer-strikes/service.js';
import { isUnmarked, type LandmarkPoint } from '../landmarks/geo.js';
import { activeLandmarks, landmarkNote } from '../landmarks/service.js';
import { escapeHtml } from '../legal/pages.js';
import { ADDITION_SEEN_MS, additionWaiting } from '../orders/additions.js';
import { drivingMeters } from '../orders/driving.js';
import { isPaymentCleared } from '../payment/status.js';
import { supportPhone } from '../restaurant-chat/service.js';
import { mapLinks } from '../taxi/map-links.js';
import { isValidPoint, type LatLng } from './geo.js';
import { loadCourierBalanceFromLedger, recordDeliveryLedgerTx } from './ledger.js';
import { clearLiveLocation, getLiveLocation, recordLiveLocation } from './live-location.js';
import { isSameWay } from './same-way.js';
import { loadCourierSettings } from './settings.js';
import { isProdRealMode } from './test-order.js';
import { noteMockLocation } from './track.js';
import { isBlocked, STRIKE_WINDOW_MS } from './watchdog-rules.js';
import {
  canTakeAnotherDelivery,
  deliveryGpsAssessment,
  isCourierOnline,
  NO_SHOW_WAIT_SECONDS,
  noShowEligibility,
  type CourierBalanceSummary,
} from './runtime-rules.js';

const OPEN_REFUND = ['REQUESTED', 'APPROVED', 'SENT', 'DISPUTED'];
const CANCELLED_ORDER_STATUSES = [
  'CANCELLATION_REQUESTED',
  'CANCELLED',
  'CUSTOMER_CANCELLED',
  'RESTAURANT_REJECTED',
  'RESTAURANT_EXPIRED',
  'PAYMENT_EXPIRED',
  'FAILED',
];
const ACTIVE_DELIVERY_STATUSES = ['ASSIGNED', 'PICKED_UP'];
const HISTORY_DELIVERY_STATUSES = ['DELIVERED', 'NO_SHOW', 'CANCELLED', 'FALLBACK_TAXI'];

export type CourierDeliveryAction = 'PICKED_UP' | 'ARRIVED' | 'DELIVERED' | 'NO_SHOW';

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

function validPointOrNull(lat?: number | null, lng?: number | null): LatLng | null {
  if (lat === undefined && lng === undefined) return null;
  if (lat === null && lng === null) return null;
  if (!isValidPoint(lat, lng)) throw new Error('NUQTA_NOTOGRI');
  return [lat as number, lng as number];
}

function pointOrThrow(lat: unknown, lng: unknown): LatLng {
  if (!isValidPoint(lat, lng)) throw new Error('NUQTA_NOTOGRI');
  return [lat as number, lng as number];
}

const deliveryOrderSelect = {
  id: true,
  code: true,
  status: true,
  restaurantId: true,
  addressText: true,
  deliveryLat: true,
  deliveryLng: true,
  phoneSnapshot: true,
  totalSom: true,
  fareOnCardSom: true,
  readyAt: true,
  paymentIsTest: true,
  restaurant: { select: { id: true, name: true, pickupAddress: true, pickupPhone: true, pickupLat: true, pickupLng: true } },
  payment: { select: { method: true } },
  items: { where: { supersededAt: null }, orderBy: { id: 'asc' }, select: { name: true, quantity: true, addition: { select: { createdAt: true } } } },
} satisfies Prisma.OrderSelect;
/** Closed deliveries show no dishes: thirty orders are read every few seconds. */
const historyOrderSelect = { ...deliveryOrderSelect, items: { ...deliveryOrderSelect.items, take: 0 } } satisfies Prisma.OrderSelect;

type DeliveryRow = Prisma.CourierDeliveryGetPayload<{ include: { order: { select: typeof deliveryOrderSelect } } }>;
type OfferRow = Prisma.CourierOfferGetPayload<{ include: { delivery: { include: { order: { select: typeof deliveryOrderSelect } } } } }>;

function paymentView(d: { deliveryFeeSom: number; foodCashSom: number; feeCashSom: number; order: { totalSom: number; payment: { method: string } | null } }) {
  const isCash = d.foodCashSom > 0 || d.feeCashSom > 0 || d.order.payment?.method === 'CASH';
  const collectFromCustomerSom = d.foodCashSom + d.feeCashSom;
  return {
    method: isCash ? ('CASH' as const) : ('CARD' as const),
    foodTotalSom: d.order.totalSom,
    payToRestaurantSom: d.foodCashSom,
    collectFromCustomerSom,
  };
}

function addressWithLandmark(addressText: string, lat: number | null, lng: number | null, landmarks: readonly LandmarkPoint[]): string {
  const note = landmarkNote(lat, lng, landmarks);
  return note ? `${addressText}\n${note}` : addressText;
}

const addedLater = (d: DeliveryRow, i: DeliveryRow['order']['items'][number]): boolean => !!i.addition && !!d.assignedAt && i.addition.createdAt > d.assignedAt;

/** Dishes the customer added after this courier took the order: said under the address, so the apps that are already installed show it. Gone once he has the food. */
function addedNote(d: DeliveryRow): string {
  if (d.status !== 'ASSIGNED') return '';
  const added = d.order.items.filter(i => addedLater(d, i));
  return added.length ? `\n➕ Qo‘shildi: ${added.map(i => `${i.quantity} ta ${i.name}`).join(', ')}. Restorandan hammasini oling.` : '';
}

async function toOfferView(o: OfferRow, landmarks: readonly LandmarkPoint[]) {
  const d = o.delivery;
  const ord = d.order;
  const r = ord.restaurant;
  const roadM = await drivingMeters(r.pickupLat, r.pickupLng, ord.deliveryLat, ord.deliveryLng);
  return {
    id: o.id,
    deliveryId: d.id,
    orderCode: ord.code,
    attemptNo: o.attemptNo,
    roundNo: o.roundNo,
    offeredAt: o.offeredAt.toISOString(),
    expiresAt: o.expiresAt.toISOString(),
    distanceM: o.distanceM,
    deliveryFeeSom: d.deliveryFeeSom,
    dsShareSom: d.dsShareSom,
    courierSom: Math.max(0, d.deliveryFeeSom - d.dsShareSom),
    payment: paymentView(d),
    restaurant: {
      id: r.id,
      name: r.name,
      address: r.pickupAddress ?? null,
      phone: r.pickupPhone ?? null,
      lat: r.pickupLat,
      lng: r.pickupLng,
      map: mapLinks(r.pickupLat, r.pickupLng),
    },
    delivery: {
      address: addressWithLandmark(ord.addressText, ord.deliveryLat, ord.deliveryLng, landmarks),
      lat: ord.deliveryLat,
      lng: ord.deliveryLng,
      /** Metres by car from the restaurant (orders/driving.ts); null when it cannot be measured. */
      roadM,
      map: mapLinks(ord.deliveryLat, ord.deliveryLng),
    },
    food: {
      ready: ord.status === 'READY',
      status: ord.status,
      readyAt: iso(ord.readyAt),
      totalSom: ord.totalSom,
    },
  };
}

async function toDeliveryView(d: DeliveryRow, landmarks: readonly LandmarkPoint[]) {
  const ord = d.order;
  const r = ord.restaurant;
  const roadM = await drivingMeters(r.pickupLat, r.pickupLng, ord.deliveryLat, ord.deliveryLng);
  const ready = ord.status === 'READY';
  const actions: CourierDeliveryAction[] =
    d.status === 'ASSIGNED'
      ? ['PICKED_UP']
      : d.status === 'PICKED_UP'
        ? d.arrivedAt
          ? ['DELIVERED', 'NO_SHOW']
          : ['ARRIVED', 'DELIVERED']
        : [];
  const noShowAvailableAt = d.arrivedAt ? new Date(d.arrivedAt.getTime() + NO_SHOW_WAIT_SECONDS * 1000).toISOString() : null;
  return {
    id: d.id,
    orderCode: ord.code,
    status: d.status,
    assignedAt: iso(d.assignedAt),
    pickedUpAt: iso(d.pickedUpAt),
    arrivedAt: iso(d.arrivedAt),
    noShowAvailableAt,
    /** Always false since 2026-12-30: the owner removed the restaurant's code. The installed courier apps ask for it only on `true`. */
    handoverCodeNeeded: false,
    deliveredAt: iso(d.deliveredAt),
    noShowAt: iso(d.noShowAt),
    deliveryFeeSom: d.deliveryFeeSom,
    dsShareSom: d.dsShareSom,
    courierSom: Math.max(0, d.deliveryFeeSom - d.dsShareSom),
    suspiciousDelivery: d.suspiciousDelivery,
    deliveredDistanceM: d.deliveredDistanceM,
    isTest: ord.paymentIsTest,
    payment: paymentView(d),
    restaurant: {
      id: r.id,
      name: r.name,
      address: r.pickupAddress ?? null,
      phone: r.pickupPhone ?? null,
      lat: r.pickupLat,
      lng: r.pickupLng,
      map: mapLinks(r.pickupLat, r.pickupLng),
    },
    delivery: {
      address: addressWithLandmark(ord.addressText, ord.deliveryLat, ord.deliveryLng, landmarks) + addedNote(d),
      lat: ord.deliveryLat,
      lng: ord.deliveryLng,
      /** Metres by car from the restaurant (orders/driving.ts); null when it cannot be measured. */
      roadM,
      customerPhone: ord.phoneSnapshot ?? null,
      map: mapLinks(ord.deliveryLat, ord.deliveryLng),
    },
    food: {
      ready,
      status: ord.status,
      readyAt: iso(ord.readyAt),
      totalSom: ord.totalSom,
    },
    actions,
    /** "Manzil o'zgardi" (address-change.ts): not for a zone price already paid by card. The server checks the rest on the tap. */
    canChangeAddress: ACTIVE_DELIVERY_STATUSES.includes(d.status) && (d.feeCashSom > 0 || d.deliveryFeeSom === 0 || ord.fareOnCardSom !== null) && ['PREPARING', 'READY'].includes(ord.status),
    /** What to count in the restaurant; `added` = the customer added it after this courier took the order. Empty for closed deliveries. */
    items: ord.items.map(i => ({ name: i.name, quantity: i.quantity, added: addedLater(d, i) })),
    deliverBlockedReason: d.status === 'PICKED_UP' && !ready ? 'Taom hali tayyor emas. Restoran „Tayyor“ni belgilagandan keyin topshiring.' : null,
  };
}

export type CourierOfferView = Awaited<ReturnType<typeof toOfferView>>;
export type CourierDeliveryView = Awaited<ReturnType<typeof toDeliveryView>>;

async function loadBalanceForCourier(tx: Prisma.TransactionClient | typeof db, courierId: string, cashLimitSom: number, now: Date): Promise<CourierBalanceSummary> {
  return loadCourierBalanceFromLedger(tx, courierId, cashLimitSom, now);
}

export async function setCourierDuty(input: { courierId: string; online: boolean; lat?: number | null; lng?: number | null; now?: Date }) {
  const now = input.now ?? new Date();
  const pt = validPointOrNull(input.lat, input.lng);
  if (input.online) {
    // K8: a blocked courier cannot go on duty (he still sees his balance and finishes deliveries already in his hands).
    const c = await db.courier.findUnique({ where: { id: input.courierId }, select: { blockedUntil: true } });
    if (c && isBlocked(c.blockedUntil, now)) throw Object.assign(new Error('KURYER_BLOKLANGAN'), { blockedUntil: c.blockedUntil!.toISOString() });
  }
  const updated = await db.courier.update({
    where: { id: input.courierId },
    data: {
      isOnline: input.online,
      onlineSince: input.online ? now : null,
      // The courier decided himself: the system's reason for switching him off no longer applies.
      dutyOffReason: null,
      ...(pt ? { lastLat: pt[0], lastLng: pt[1], lastLocationAt: now } : {}),
    },
    select: { id: true, isActive: true, isOnline: true, lastLocationAt: true },
  });
  if (!input.online) clearLiveLocation(input.courierId);
  else if (pt) recordLiveLocation(input.courierId, { lat: pt[0], lng: pt[1] }, now.getTime(), true);
  return {
    online: updated.isOnline,
    effectiveOnline: isCourierOnline(updated, now),
    lastLocationAt: iso(updated.lastLocationAt),
  };
}

export async function updateCourierLocation(input: { courierId: string; lat: number; lng: number; heading?: number | null; mock?: boolean; now?: Date }) {
  const now = input.now ?? new Date();
  const pt = pointOrThrow(input.lat, input.lng);
  if (input.mock === true) await noteMockLocation({ courierId: input.courierId, now });
  const { shouldFlushDb } = recordLiveLocation(input.courierId, { lat: pt[0], lng: pt[1], heading: input.heading ?? null }, now.getTime(), false);
  const updated = shouldFlushDb
    ? await db.courier.update({
        where: { id: input.courierId },
        data: { lastLat: pt[0], lastLng: pt[1], lastLocationAt: now },
        select: { isActive: true, isOnline: true, lastLocationAt: true },
      })
    : await db.courier.findUniqueOrThrow({
        where: { id: input.courierId },
        select: { isActive: true, isOnline: true },
      }).then(c => ({ ...c, lastLocationAt: now }));
  return {
    online: updated.isOnline,
    effectiveOnline: isCourierOnline(updated, now),
    lastLocationAt: iso(updated.lastLocationAt),
  };
}

export async function getCourierState(courierId: string, now = new Date()) {
  const [courier, settings, landmarks, active, pendingOffers, history] = await Promise.all([
    db.courier.findUnique({
      where: { id: courierId },
      select: {
        id: true, name: true, phone: true, transport: true, isActive: true, isOnline: true, lastLat: true, lastLng: true, lastLocationAt: true, cashLimitSom: true,
        blockedUntil: true, dutyOffReason: true,
        _count: { select: { strikes: { where: { revokedAt: null, createdAt: { gte: new Date(now.getTime() - STRIKE_WINDOW_MS) } } } } },
      },
    }),
    loadCourierSettings(),
    activeLandmarks().catch(() => [] as LandmarkPoint[]),
    db.courierDelivery.findMany({
      where: { courierId, status: { in: ACTIVE_DELIVERY_STATUSES } },
      include: { order: { select: deliveryOrderSelect } },
      orderBy: [{ assignedAt: 'asc' }, { createdAt: 'asc' }],
    }),
    db.courierOffer.findMany({
      where: { courierId, status: 'PENDING', expiresAt: { gt: now }, delivery: { status: 'OFFERED' } },
      include: { delivery: { include: { order: { select: deliveryOrderSelect } } } },
      orderBy: { offeredAt: 'asc' },
      take: 1,
    }),
    db.courierDelivery.findMany({
      where: { courierId, status: { in: HISTORY_DELIVERY_STATUSES }, updatedAt: { gte: new Date(now.getTime() - 24 * 3_600_000) } },
      include: { order: { select: historyOrderSelect } },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: 30,
    }),
  ]);
  if (!courier) throw new Error('KURYER_TOPILMADI');
  const live = getLiveLocation(courierId, now.getTime());
  const liveAt = live ? new Date(live.updatedAt) : null;
  const freshestLocationAt =
    liveAt && (!courier.lastLocationAt || liveAt > courier.lastLocationAt) ? liveAt : courier.lastLocationAt;
  const cashLimitSom = courier.cashLimitSom ?? settings.defaultCashLimitSom;
  const balance = await loadBalanceForCourier(db, courierId, cashLimitSom, now);
  return {
    serverNow: now.toISOString(),
    courier: { id: courier.id, name: courier.name, phone: courier.phone, transport: courier.transport },
    online: courier.isOnline,
    effectiveOnline: isCourierOnline({ ...courier, lastLocationAt: freshestLocationAt }, now),
    lastLocationAt: iso(freshestLocationAt),
    /** K8: why the system switched duty off (MISSED_OFFERS | SILENT | BLOCKED), the block, and active strikes of the last 30 days. */
    duty: {
      offReason: courier.isOnline ? null : courier.dutyOffReason,
      blockedUntil: isBlocked(courier.blockedUntil, now) ? iso(courier.blockedUntil) : null,
      activeStrikes: courier._count.strikes,
    },
    offer: pendingOffers[0] ? await toOfferView(pendingOffers[0], landmarks) : null,
    activeDeliveries: await Promise.all(active.map(d => toDeliveryView(d, landmarks))),
    history: await Promise.all(history.map(d => toDeliveryView(d, landmarks))),
    balance,
    /** The number behind "DS ga qo'ng'iroq"; null = not configured, then the app shows no such button. */
    supportPhone: supportPhone(),
  };
}

export async function acceptCourierOffer(input: { courierId: string; offerId: string; lat?: number | null; lng?: number | null; now?: Date }) {
  const now = input.now ?? new Date();
  const pt = validPointOrNull(input.lat, input.lng);
  const settings = await loadCourierSettings();

  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7054, hashtext(${input.courierId}))`;
    const offer = await tx.courierOffer.findUnique({
      where: { id: input.offerId },
      include: { delivery: { include: { order: { select: { id: true, status: true, restaurantId: true } } } } },
    });
    if (!offer) throw new Error('TAKLIF_TOPILMADI');
    if (offer.courierId !== input.courierId) throw new Error('KURYER_RUXSAT_YOQ');

    await tx.$queryRaw`SELECT "id" FROM "CourierDelivery" WHERE "id" = ${offer.deliveryId} FOR UPDATE`;
    const freshOffer = await tx.courierOffer.findUniqueOrThrow({ where: { id: offer.id } });
    const delivery = await tx.courierDelivery.findUniqueOrThrow({
      where: { id: offer.deliveryId },
      include: { order: { select: { id: true, status: true, restaurantId: true, customerId: true, addressText: true, deliveryLat: true, deliveryLng: true, restaurant: { select: { pickupLat: true, pickupLng: true } } } } },
    });

    if (freshOffer.status === 'ACCEPTED' && delivery.courierId === input.courierId && ACTIVE_DELIVERY_STATUSES.includes(delivery.status)) {
      return { changed: false, alreadyAccepted: true, deliveryId: delivery.id };
    }
    if (freshOffer.status !== 'PENDING' || freshOffer.expiresAt <= now || delivery.status !== 'OFFERED') {
      throw new Error('TAKLIF_ESKIRGAN');
    }

    const courier = await tx.courier.findUniqueOrThrow({ where: { id: input.courierId }, select: { id: true, isActive: true, transport: true, blockedUntil: true } });
    if (!courier.isActive) throw new Error('KURYER_RUXSAT_YOQ');
    if (isBlocked(courier.blockedUntil, now)) throw Object.assign(new Error('KURYER_BLOKLANGAN'), { blockedUntil: courier.blockedUntil!.toISOString() });
    if (CANCELLED_ORDER_STATUSES.includes(delivery.order.status)) throw new Error('BUYURTMA_BEKOR_QILINGAN');

    const active = await tx.courierDelivery.findMany({
      where: { courierId: input.courierId, status: { in: ACTIVE_DELIVERY_STATUSES } },
      select: { status: true, order: { select: { restaurantId: true, customerId: true, addressText: true, deliveryLat: true, deliveryLng: true } } },
    });
    const next = delivery.order;
    const summaries = await Promise.all(active.map(async a => ({
      restaurantId: a.order.restaurantId,
      status: a.status,
      sameWay: a.order.restaurantId === next.restaurantId && await isSameWay(next.restaurant, a.order, next),
    })));
    if (!canTakeAnotherDelivery(summaries, next.restaurantId)) {
      throw new Error('IKKI_BUYURTMA_CHEKLOVI');
    }

    await tx.courierOffer.update({ where: { id: freshOffer.id }, data: { status: 'ACCEPTED', respondedAt: now } });
    await tx.courierDelivery.update({
      where: { id: delivery.id },
      data: {
        status: 'ASSIGNED',
        courierId: input.courierId,
        assignedAt: now,
        transport: courier.transport,
        handoverCode: null,
        ...(pt ? { assignedLat: pt[0], assignedLng: pt[1] } : {}),
      },
    });
    if (pt) {
      await tx.courier.update({ where: { id: input.courierId }, data: { lastLat: pt[0], lastLng: pt[1], lastLocationAt: now } });
    }
    await tx.orderEvent.create({
      data: {
        orderId: delivery.orderId,
        actorTelegramId: input.courierId,
        actorType: 'COURIER',
        action: 'COURIER_ASSIGNED',
        fromStatus: delivery.order.status,
        toStatus: delivery.order.status,
        details: { deliveryId: delivery.id, offerId: freshOffer.id, attemptNo: freshOffer.attemptNo },
      },
    });
    return { changed: true, alreadyAccepted: false, deliveryId: delivery.id };
  });
}

export async function declineCourierOffer(input: { courierId: string; offerId: string; now?: Date }) {
  const now = input.now ?? new Date();
  return db.$transaction(async tx => {
    const offer = await tx.courierOffer.findUnique({ where: { id: input.offerId }, select: { id: true, deliveryId: true, courierId: true } });
    if (!offer) throw new Error('TAKLIF_TOPILMADI');
    if (offer.courierId !== input.courierId) throw new Error('KURYER_RUXSAT_YOQ');

    await tx.$queryRaw`SELECT "id" FROM "CourierDelivery" WHERE "id" = ${offer.deliveryId} FOR UPDATE`;
    const freshOffer = await tx.courierOffer.findUniqueOrThrow({ where: { id: offer.id } });
    const delivery = await tx.courierDelivery.findUniqueOrThrow({
      where: { id: offer.deliveryId },
      include: { order: { select: { id: true, status: true } } },
    });
    if (freshOffer.status === 'DECLINED') return { changed: false };
    if (freshOffer.status !== 'PENDING') throw new Error('TAKLIF_ESKIRGAN');

    await tx.courierOffer.update({ where: { id: freshOffer.id }, data: { status: 'DECLINED', respondedAt: now } });
    if (delivery.status === 'OFFERED') {
      await tx.courierDelivery.update({ where: { id: delivery.id }, data: { status: 'SEARCHING', courierId: null } });
    }
    await tx.orderEvent.create({
      data: {
        orderId: delivery.orderId,
        actorTelegramId: input.courierId,
        actorType: 'COURIER',
        action: 'COURIER_OFFER_DECLINED',
        fromStatus: delivery.order.status,
        toStatus: delivery.order.status,
        details: { deliveryId: delivery.id, offerId: freshOffer.id, attemptNo: freshOffer.attemptNo },
      },
    });
    return { changed: true };
  });
}

export async function markCourierPickedUp(input: { courierId: string; deliveryId: string; lat?: number | null; lng?: number | null; now?: Date }) {
  const now = input.now ?? new Date();
  const pt = validPointOrNull(input.lat, input.lng);
  return db.$transaction(async tx => {
    const candidate = await tx.courierDelivery.findUnique({ where: { id: input.deliveryId }, select: { orderId: true } });
    if (!candidate) throw new Error('YETKAZISH_TOPILMADI');
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${candidate.orderId} FOR UPDATE`;
    const delivery = await tx.courierDelivery.findUniqueOrThrow({
      where: { id: input.deliveryId },
      include: { order: { select: { id: true, status: true } } },
    });
    if (delivery.courierId !== input.courierId) throw new Error('KURYER_RUXSAT_YOQ');
    if (delivery.status === 'PICKED_UP') return { changed: false, status: 'PICKED_UP' as const };
    if (delivery.status !== 'ASSIGNED') throw new Error('YETKAZISH_ESKIRGAN');
    if (CANCELLED_ORDER_STATUSES.includes(delivery.order.status)) throw new Error('BUYURTMA_BEKOR_QILINGAN');
    // Dishes were added this very moment and his screen does not show them yet: a second tap, after the next poll, is made with the new sum in sight.
    if (await additionWaiting(tx, delivery.orderId, new Date(now.getTime() - ADDITION_SEEN_MS))) throw new Error('YETKAZISH_ESKIRGAN');

    await tx.courierDelivery.update({
      where: { id: delivery.id },
      data: { status: 'PICKED_UP', pickedUpAt: now, ...(pt ? { pickedUpLat: pt[0], pickedUpLng: pt[1] } : {}) },
    });
    if (pt) {
      await tx.courier.update({ where: { id: input.courierId }, data: { lastLat: pt[0], lastLng: pt[1], lastLocationAt: now } });
    }
    await tx.orderEvent.create({
      data: {
        orderId: delivery.orderId,
        actorTelegramId: input.courierId,
        actorType: 'COURIER',
        action: 'COURIER_PICKED_UP',
        fromStatus: delivery.order.status,
        toStatus: delivery.order.status,
        details: { deliveryId: delivery.id },
      },
    });
    return { changed: true, status: 'PICKED_UP' as const };
  });
}

export async function markCourierArrived(input: { courierId: string; deliveryId: string; lat: number; lng: number; now?: Date }) {
  const now = input.now ?? new Date();
  const pt = pointOrThrow(input.lat, input.lng);
  return db.$transaction(async tx => {
    const candidate = await tx.courierDelivery.findUnique({ where: { id: input.deliveryId }, select: { orderId: true } });
    if (!candidate) throw new Error('YETKAZISH_TOPILMADI');
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${candidate.orderId} FOR UPDATE`;
    const delivery = await tx.courierDelivery.findUniqueOrThrow({
      where: { id: input.deliveryId },
      include: { order: { select: { id: true, status: true } } },
    });
    if (delivery.courierId !== input.courierId) throw new Error('KURYER_RUXSAT_YOQ');
    if (delivery.status === 'ASSIGNED') throw new Error('AVVAL_TAOMNI_OLING');
    if (delivery.status !== 'PICKED_UP') throw new Error('YETKAZISH_ESKIRGAN');
    if (CANCELLED_ORDER_STATUSES.includes(delivery.order.status)) throw new Error('BUYURTMA_BEKOR_QILINGAN');

    if (delivery.arrivedAt) {
      return {
        changed: false,
        arrivedAt: delivery.arrivedAt.toISOString(),
        noShowAvailableAt: new Date(delivery.arrivedAt.getTime() + NO_SHOW_WAIT_SECONDS * 1000).toISOString(),
      };
    }

    await tx.courierDelivery.update({
      where: { id: delivery.id },
      data: { arrivedAt: now, arrivedLat: pt[0], arrivedLng: pt[1] },
    });
    await tx.courier.update({ where: { id: input.courierId }, data: { lastLat: pt[0], lastLng: pt[1], lastLocationAt: now } });
    await tx.orderEvent.create({
      data: {
        orderId: delivery.orderId,
        actorTelegramId: input.courierId,
        actorType: 'COURIER',
        action: 'COURIER_ARRIVED',
        fromStatus: delivery.order.status,
        toStatus: delivery.order.status,
        details: { deliveryId: delivery.id, arrivedAt: now.toISOString() },
      },
    });
    return {
      changed: true,
      arrivedAt: now.toISOString(),
      noShowAvailableAt: new Date(now.getTime() + NO_SHOW_WAIT_SECONDS * 1000).toISOString(),
    };
  });
}

export type CourierDeliveryCompleteResult =
  | { changed: true; orderCode: string; distanceM: number | null; suspicious: boolean; commission: AccrueResult }
  | { changed: false; orderCode: string; reason: 'ALREADY_DELIVERED'; distanceM: number | null; suspicious: boolean };

/**
 * Single locked place that closes a DS Kuryer delivery: PICKED_UP -> DELIVERED, Order READY -> COMPLETED,
 * immutable OrderEvent, and commission accrual in the same transaction.
 */
export async function completeCourierDelivery(input: {
  courierId: string;
  deliveryId: string;
  lat: number;
  lng: number;
  /** K8: the phone says this fix comes from a mock (fake) location app. */
  mock?: boolean;
  now?: Date;
}): Promise<CourierDeliveryCompleteResult> {
  const now = input.now ?? new Date();
  const pt = pointOrThrow(input.lat, input.lng);
  if (input.mock === true) await noteMockLocation({ courierId: input.courierId, now, deliveryIds: [input.deliveryId] });

  const txResult = await db.$transaction(async tx => {
    const candidate = await tx.courierDelivery.findUnique({ where: { id: input.deliveryId }, select: { orderId: true } });
    if (!candidate) throw new Error('YETKAZISH_TOPILMADI');
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${candidate.orderId} FOR UPDATE`;
    const delivery = await tx.courierDelivery.findUniqueOrThrow({
      where: { id: input.deliveryId },
      include: {
        courier: { select: { name: true } },
        order: {
          include: {
            payment: { select: { status: true, isTest: true } },
            refundRequests: { where: WHOLE_REFUND, select: { status: true } },
          },
        },
      },
    });
    if (delivery.courierId !== input.courierId) throw new Error('KURYER_RUXSAT_YOQ');
    const order = delivery.order;
    if (delivery.status === 'DELIVERED') {
      return {
        changed: false as const,
        orderCode: order.code,
        reason: 'ALREADY_DELIVERED' as const,
        distanceM: delivery.deliveredDistanceM,
        suspicious: delivery.suspiciousDelivery,
        courierName: delivery.courier?.name ?? '',
        farAway: false,
        mockSeen: false,
      };
    }
    if (delivery.status === 'ASSIGNED') throw new Error('AVVAL_TAOMNI_OLING');
    if (delivery.status !== 'PICKED_UP') throw new Error('YETKAZISH_ESKIRGAN');
    if (CANCELLED_ORDER_STATUSES.includes(order.status)) throw new Error('BUYURTMA_BEKOR_QILINGAN');
    if (order.refundRequests.some(r => OPEN_REFUND.includes(r.status))) throw new Error('QAYTARISH_JARAYONIDA');
    if (order.status !== 'READY') throw new Error('BUYURTMA_HALI_TAYYOR_EMAS');
    if (!isPaymentCleared(order.payment?.status)) throw new Error('TOLOV_TASDIQLANMAGAN');

    const customerPoint: LatLng | null =
      order.deliveryLat !== null && order.deliveryLng !== null && !isUnmarked(order.deliveryLat, order.deliveryLng) ? [order.deliveryLat, order.deliveryLng] : null;
    const gps = deliveryGpsAssessment(pt, customerPoint);
    // K8: a delivery during which a mock location was seen is always suspicious, even right at the door.
    const mockSeen = delivery.mockDetected || input.mock === true;
    const assessment = { ...gps, suspicious: gps.suspicious || mockSeen };

    const moved = await tx.courierDelivery.updateMany({
      where: { id: delivery.id, status: 'PICKED_UP' },
      data: {
        status: 'DELIVERED',
        deliveredAt: now,
        deliveredLat: pt[0],
        deliveredLng: pt[1],
        deliveredDistanceM: assessment.distanceM,
        suspiciousDelivery: assessment.suspicious,
      },
    });
    const done = await tx.order.updateMany({
      where: { id: order.id, status: 'READY' },
      data: { status: 'COMPLETED', courierDeliveredAt: now },
    });
    if (moved.count !== 1 || done.count !== 1) throw new Error('YETKAZISH_ESKIRGAN');

    await tx.courier.update({ where: { id: input.courierId }, data: { lastLat: pt[0], lastLng: pt[1], lastLocationAt: now } });
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        actorTelegramId: input.courierId,
        actorType: 'COURIER',
        action: 'COURIER_DELIVERY_CONFIRMED',
        fromStatus: 'READY',
        toStatus: 'COMPLETED',
        details: {
          deliveryId: delivery.id,
          distanceM: assessment.distanceM,
          suspicious: assessment.suspicious,
          confirmedAt: now.toISOString(),
          mock: order.paymentIsTest,
        },
      },
    });
    const commission = await accrueCommissionTx(tx, order.id, { id: 'courier-delivery-confirmation', type: 'SYSTEM' });
    if (!(order.paymentIsTest && isProdRealMode())) {
      await recordDeliveryLedgerTx(tx, {
        courierId: input.courierId,
        deliveryId: delivery.id,
        orderId: order.id,
        status: 'DELIVERED',
        deliveryFeeSom: delivery.deliveryFeeSom,
        dsShareSom: delivery.dsShareSom,
        foodCashSom: delivery.foodCashSom,
        feeCashSom: delivery.feeCashSom,
        actorId: input.courierId,
      });
    }
    return {
      changed: true as const,
      orderCode: order.code,
      distanceM: assessment.distanceM,
      suspicious: assessment.suspicious,
      commission,
      courierName: delivery.courier?.name ?? '',
      farAway: gps.suspicious,
      mockSeen,
    };
  });

  if (txResult.changed) recordLiveLocation(input.courierId, { lat: pt[0], lng: pt[1] }, now.getTime(), true);
  if (txResult.changed && txResult.suspicious) {
    const reasons = [
      ...(txResult.farAway ? [`mijoz nuqtasidan ${txResult.distanceM} m uzoqda`] : []),
      ...(txResult.mockSeen ? ['yetkazish paytida telefonda soxta GPS ishlagan'] : []),
    ].join(', ');
    await notifyAdmins(
      `⚠️ Shubhali yetkazish #${escapeHtml(txResult.orderCode)}: kuryer ${escapeHtml(txResult.courierName)} „Yetkazildi“ni bosdi (${reasons}).`,
    ).catch(() => undefined);
  }
  const { courierName: _courierName, farAway: _farAway, mockSeen: _mockSeen, ...out } = txResult;
  return out;
}

export async function reportCourierNoShow(input: { courierId: string; deliveryId: string; lat: number; lng: number; now?: Date }) {
  const now = input.now ?? new Date();
  const pt = pointOrThrow(input.lat, input.lng);

  const txResult = await db.$transaction(async tx => {
    const candidate = await tx.courierDelivery.findUnique({ where: { id: input.deliveryId }, select: { orderId: true } });
    if (!candidate) throw new Error('YETKAZISH_TOPILMADI');
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${candidate.orderId} FOR UPDATE`;
    const delivery = await tx.courierDelivery.findUniqueOrThrow({
      where: { id: input.deliveryId },
      include: {
        courier: { select: { name: true } },
        order: { include: { refundRequests: { where: WHOLE_REFUND, select: { status: true } }, payment: { select: { method: true } } } },
      },
    });
    if (delivery.courierId !== input.courierId) throw new Error('KURYER_RUXSAT_YOQ');
    const order = delivery.order;
    if (delivery.status === 'NO_SHOW') {
      return {
        changed: false as const,
        orderCode: order.code,
        distanceM: delivery.noShowDistanceM,
        strikes: null as number | null,
        courierName: delivery.courier?.name ?? '',
        cashOrder: delivery.foodCashSom > 0 || order.payment?.method === 'CASH',
      };
    }
    if (delivery.status === 'ASSIGNED') throw new Error('AVVAL_TAOMNI_OLING');
    if (delivery.status !== 'PICKED_UP') throw new Error('YETKAZISH_ESKIRGAN');
    if (CANCELLED_ORDER_STATUSES.includes(order.status)) throw new Error('BUYURTMA_BEKOR_QILINGAN');
    if (order.refundRequests.some(r => OPEN_REFUND.includes(r.status))) throw new Error('QAYTARISH_JARAYONIDA');

    const customerPoint: LatLng | null =
      order.deliveryLat !== null && order.deliveryLng !== null && !isUnmarked(order.deliveryLat, order.deliveryLng) ? [order.deliveryLat, order.deliveryLng] : null;
    const check = noShowEligibility({ arrivedAt: delivery.arrivedAt, now, courierPoint: pt, customerPoint });
    if (!check.ok) {
      if (check.reason === 'NOT_ARRIVED') throw new Error('AVVAL_YETIB_BORING');
      if (check.reason === 'WAIT_NOT_OVER') throw Object.assign(new Error('KUTISH_VAQTI_TUGAMADI'), { remainingSeconds: check.remainingSeconds });
      throw Object.assign(new Error('MANZILDAN_UZOQ'), { distanceM: check.distanceM });
    }

    await tx.courierDelivery.update({
      where: { id: delivery.id },
      data: {
        status: 'NO_SHOW',
        noShowAt: now,
        noShowLat: pt[0],
        noShowLng: pt[1],
        noShowDistanceM: check.distanceM,
      },
    });
    await tx.courier.update({ where: { id: input.courierId }, data: { lastLat: pt[0], lastLng: pt[1], lastLocationAt: now } });
    await tx.order.update({ where: { id: order.id }, data: { status: 'FAILED' } });
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        actorTelegramId: input.courierId,
        actorType: 'COURIER',
        action: 'COURIER_NO_SHOW',
        fromStatus: order.status,
        toStatus: 'FAILED',
        details: { deliveryId: delivery.id, distanceM: check.distanceM, noShowAt: now.toISOString() },
      },
    });
    const strike = order.paymentIsTest
      ? null
      : await recordStrikeTx(tx, {
          customerId: order.customerId,
          orderId: order.id,
          source: 'COURIER',
          reportedBy: input.courierId,
          note: 'Mijoz kuryer buyurtmasini olmadi (10 daqiqa kutildi)',
        });
    if (!(order.paymentIsTest && isProdRealMode())) {
      await recordDeliveryLedgerTx(tx, {
        courierId: input.courierId,
        deliveryId: delivery.id,
        orderId: order.id,
        status: 'NO_SHOW',
        deliveryFeeSom: delivery.deliveryFeeSom,
        dsShareSom: delivery.dsShareSom,
        foodCashSom: 0,
        feeCashSom: 0,
        actorId: input.courierId,
      });
    }
    return {
      changed: true as const,
      orderCode: order.code,
      distanceM: check.distanceM,
      strikes: strike && 'standing' in strike ? strike.standing.strikes : null,
      courierName: delivery.courier?.name ?? '',
      cashOrder: delivery.foodCashSom > 0 || order.payment?.method === 'CASH',
    };
  });

  if (txResult.changed) {
    recordLiveLocation(input.courierId, { lat: pt[0], lng: pt[1] }, now.getTime(), true);
    const returnNote = txResult.cashOrder ? ' Naqd buyurtma: taom restoranga qaytariladi.' : '';
    const strikeNote = txResult.strikes !== null ? ` Mijoz ogohlantirishlari: ${txResult.strikes}.` : '';
    await notifyAdmins(
      `🚫 Mijoz olmadi #${txResult.orderCode}: kuryer ${txResult.courierName} 10 daqiqa kutdi.${strikeNote}${returnNote}`,
    ).catch(() => undefined);
  }
  return { changed: txResult.changed, orderCode: txResult.orderCode, distanceM: txResult.distanceM, strikes: txResult.strikes };
}
