import { WHOLE_REFUND } from '../refunds/workflow.js';
import { shortageSelect, shortageView } from '../order-shortage/state.js';
import { effectiveTotalSom } from '../order-shortage/state.js';
import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { drivingMeters } from '../orders/driving.js';
import { adminActionsFor, type AdminOrderAction } from '../admin-orders/actions.js';

/**
 * DS Admin "Bugun": each of today's real orders with who ordered, what, from which channel, who delivered it and when each step happened.
 * READ-ONLY.
 */
export const ORDER_LIST_LIMIT = 50;

/**
 * Where the order was placed. No column records it, so it is read from the customer:
 *  - TELEGRAM: a Telegram customer that never had an app session (Mini App or the bot chat),
 *  - APP: an app (APK) customer without Telegram,
 *  - APP_OR_TELEGRAM: an app customer linked to Telegram: both are possible.
 */
export type OrderChannel = 'TELEGRAM' | 'APP' | 'APP_OR_TELEGRAM';
export const channelOf = (telegramUserId: string | null, appSessions: number): OrderChannel =>
  appSessions === 0 ? 'TELEGRAM' : telegramUserId ? 'APP_OR_TELEGRAM' : 'APP';

export type OrderStage = 'DELIVERED' | 'CANCELLED' | 'IN_PROGRESS';

export interface TodayOrderStep { at: string; text: string }

/** One dot of the order card's progress line. CURRENT = the last step reached by an order that is still running; CANCELLED ends a closed one. */
export type TrackKey = 'PLACED' | 'PAID' | 'ACCEPTED' | 'READY' | 'ON_WAY' | 'DONE' | 'CLOSED';
export interface TrackStep { key: TrackKey; label: string; at: string | null; state: 'DONE' | 'CURRENT' | 'FUTURE' | 'CANCELLED' }

export interface TodayOrderView {
  code: string;
  createdAt: string;
  status: string;
  stage: OrderStage;
  restaurantId: string;
  restaurantName: string;
  restaurantPhone: string | null;
  restaurantPhone2: string | null;
  totalSom: number;
  /** "A dish ran out": what the restaurant asked and what became of it. */
  shortage: ReturnType<typeof shortageView>;
  /** The money is confirmed (card) or the restaurant took the cash order. */
  paid: boolean;
  /** The restaurant accepted the order (the same rule the customer sees); always true once it is ready. */
  accepted: boolean;
  track: TrackStep[];
  /** Why a cancelled order was closed and by whom; null for every other order. */
  closeReason: string | null;
  /** The order's unresolved support conversation, if any: "Mijozga yozish" continues it. */
  openTicketId: string | null;
  /** CARD | CASH | CARD_MANUAL; null when no payment row exists yet. */
  paymentMethod: string | null;
  items: Array<{ name: string; quantity: number; subtotalSom: number }>;
  customer: { name: string | null; phone: string | null; telegramUserId: string | null; channel: OrderChannel; earlierOrders: number };
  delivery: {
    /** TAXI | SELF (the restaurant walks it) | PICKUP (the customer collects it) | COURIER */
    mode: string;
    address: string;
    lat: number | null;
    lng: number | null;
    /** Taxi company of the latest dispatch (or the one chosen at checkout). */
    taxiCompany: string | null;
    /** DS courier of a COURIER order, once one took it. */
    courierName: string | null;
    /** Who confirmed the hand-over: TAXI (operator), COURIER, RESTAURANT (walked / picked up), null = not confirmed yet. */
    confirmedBy: 'TAXI' | 'COURIER' | 'RESTAURANT' | null;
    deliveredAt: string | null;
    /** The customer pressed "Oldim" in the app. */
    customerReceivedAt: string | null;
    /** Restaurant -> customer along car roads (same router as the taxi and courier apps); null = no car road near one of the points. */
    roadM: number | null;
    /** "Manzil o'zgardi" may be pressed now (courier/address-change.ts). */
    canChangeAddress: boolean;
  };
  /** "Boshqarish" buttons the administrator may press for the restaurant / taxi now (admin-orders/actions.ts). */
  adminActions: AdminOrderAction[];
  rating: number | null;
  tickets: number;
  steps: TodayOrderStep[];
}

const DELIVERED = new Set<Row['status']>(['COMPLETED', 'DELIVERY_ASSUMED']);
const CANCELLED = new Set<Row['status']>(['CUSTOMER_CANCELLED', 'RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED', 'PAYMENT_EXPIRED', 'CANCELLED', 'FAILED']);
export const stageOf = (status: Row['status']): OrderStage => DELIVERED.has(status) ? 'DELIVERED' : CANCELLED.has(status) ? 'CANCELLED' : 'IN_PROGRESS';

import { ADDRESS_CHANGED, canChangeAddress } from '../courier/address-change.js';
import { closeReasonOf, reasonText } from './close-reason.js';
import { ORDER_REPLACED, UNPAID_CANCELLED } from '../orders/cancel-event.js';
export { closeReasonOf };

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

export const ORDER_SELECT = {
  id: true, code: true, createdAt: true, status: true, totalSom: true, customerId: true, phoneSnapshot: true, restaurantId: true,
  createdViaBot: true, isDemo: true, paymentIsTest: true, restaurantDeadlineAt: true, createdByAdminTelegramId: true,
  refundRequests: { where: WHOLE_REFUND, orderBy: { number: 'desc' as const }, take: 1, select: { status: true } },
  prepChosenMinutes: true, prepChosenAt: true, courierDeliveredAt: true,
  shortages: shortageSelect,
  events: { where: { action: { in: [ADDRESS_CHANGED, UNPAID_CANCELLED, ORDER_REPLACED] as string[] } }, orderBy: { createdAt: 'asc' as const }, select: { action: true, createdAt: true, actorType: true, details: true } },
  addressText: true, deliveryLat: true, deliveryLng: true, deliveryMode: true, deliveryPreference: true,
  acceptedAt: true, paymentVerifiedAt: true, readyAt: true, selfDeliveredAt: true, pickedUpAt: true, customerReceivedAt: true,
  cancelledAt: true, cancelReason: true, rejectedAt: true, rejectReason: true,
  restaurant: { select: { name: true, pickupPhone: true, pickupPhone2: true, pickupLat: true, pickupLng: true } },
  taxiCompany: { select: { name: true } },
  payment: { select: { method: true, status: true } },
  items: { where: { supersededAt: null }, orderBy: { id: 'asc' }, select: { name: true, quantity: true, subtotalSom: true } },
  taxiDispatches: {
    orderBy: { attemptNo: 'asc' },
    select: { id: true, attemptNo: true, status: true, acceptedAt: true, dispatchedAt: true, deliveredAt: true, taxiCompany: { select: { name: true } } },
  },
  courierDeliveries: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, courierId: true, assignedAt: true, pickedUpAt: true, deliveredAt: true, courier: { select: { name: true } } } },
  supportTickets: { where: { status: { in: ['OPEN', 'IN_PROGRESS'] } }, take: 1, select: { id: true } },
  customer: { select: { displayName: true, phone: true, telegramUserId: true, _count: { select: { guestSessions: true } } } },
  rating: { select: { stars: true } },
  _count: { select: { supportTickets: true } },
} satisfies Prisma.OrderSelect;

export type OrderHistoryRow = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;
type Row = OrderHistoryRow;

const REAL = { createdViaBot: true, paymentIsTest: false, isDemo: false } as const;

function loadRows(where: Prisma.OrderWhereInput) {
  return db.order.findMany({ where: { ...REAL, ...where }, orderBy: { createdAt: 'desc' }, take: ORDER_LIST_LIMIT, select: ORDER_SELECT });
}

/** An unfinished order older than this is a forgotten row, not something to put on the home screen. */
const ACTIVE_DAYS = 14;

/** Statuses that are only reached after the restaurant accepted. */
const AFTER_ACCEPT = ['READY', 'TAXI_REQUESTED', 'DRIVER_ASSIGNED', 'DELIVERY_ASSUMED', 'COMPLETED'] as const;

/** The same rule as the customer's `restaurantAccepted`: cash = the cash accept, card = the one-tap "Qabul qildim" (prepChosenMinutes). */
export function isAccepted(o: Pick<Row, 'status' | 'prepChosenMinutes' | 'payment'>): boolean {
  if ((AFTER_ACCEPT as readonly string[]).includes(o.status)) return true;
  return o.payment?.method === 'CASH' ? o.payment.status === 'CASH_ACCEPTED' : o.prepChosenMinutes !== null;
}
/** [isAccepted] as a filter, without the closed orders: "Buyurtmalar" on the home screen (owner decision 2026-12-12). */
export const ACCEPTED_WHERE: Prisma.OrderWhereInput = { OR: [
  { status: { in: [...AFTER_ACCEPT] } },
  { status: { in: ['PAYMENT_CONFIRMED', 'ACCEPTED', 'PREPARING', 'CANCELLATION_REQUESTED'] },
    OR: [{ payment: { is: { method: 'CASH', status: 'CASH_ACCEPTED' } } }, { prepChosenMinutes: { not: null }, NOT: { payment: { is: { method: 'CASH' } } } }] },
] };

const isPaid = (o: Pick<Row, 'payment'>): boolean => ['CONFIRMED_MANUAL', 'CASH_ACCEPTED'].includes(o.payment?.status ?? '');

type TrackSource = Pick<Row, 'status' | 'createdAt' | 'acceptedAt' | 'paymentVerifiedAt' | 'prepChosenAt' | 'prepChosenMinutes' | 'readyAt' | 'selfDeliveredAt' | 'pickedUpAt'
  | 'customerReceivedAt' | 'courierDeliveredAt' | 'cancelledAt' | 'rejectedAt' | 'deliveryMode' | 'taxiDispatches' | 'courierDeliveries' | 'payment'>;

const deliveredAtOf = (o: TrackSource): Date | null =>
  o.taxiDispatches.find(d => d.deliveredAt)?.deliveredAt ?? o.courierDeliveredAt ?? o.courierDeliveries[0]?.deliveredAt ?? o.selfDeliveredAt ?? o.pickedUpAt ?? null;

/** The four or five dots of the order card. A card order shows "Tölov" until its money is confirmed; a closed order shows how far it got and then the end. */
export function trackOf(o: TrackSource): TrackStep[] {
  const stage = stageOf(o.status);
  const accepted = isAccepted(o);
  const card = o.payment?.method !== 'CASH';
  const unpaid = card && !isPaid(o) && !accepted;
  const way = o.deliveryMode === 'COURIER' ? o.courierDeliveries[0]?.pickedUpAt ?? null : o.taxiDispatches[o.taxiDispatches.length - 1]?.dispatchedAt ?? null;
  const ready = o.readyAt !== null || stage === 'DELIVERED' || (AFTER_ACCEPT as readonly string[]).includes(o.status);
  const acceptedAt = card ? o.prepChosenAt ?? o.acceptedAt : o.acceptedAt;

  const all: Array<{ key: TrackKey; label: string; at: Date | null; done: boolean }> = [
    { key: 'PLACED', label: 'Tuşdi', at: o.createdAt, done: true },
    ...(unpaid ? [{ key: 'PAID' as const, label: 'Tölov', at: o.paymentVerifiedAt, done: false }] : []),
    { key: 'ACCEPTED', label: 'Qabul', at: acceptedAt, done: accepted },
    { key: 'READY', label: 'Tayyor', at: o.readyAt, done: ready },
    // Nobody reports "left" for a walking or pickup order; an unpaid one keeps five dots.
    ...((o.deliveryMode === 'TAXI' || o.deliveryMode === 'COURIER') && !unpaid ? [{ key: 'ON_WAY' as const, label: 'Yölda', at: way, done: way !== null || stage === 'DELIVERED' }] : []),
    { key: 'DONE', label: o.deliveryMode === 'PICKUP' ? 'Olib ketdi' : 'Yetkazildi', at: deliveredAtOf(o), done: stage === 'DELIVERED' },
  ];
  if (stage === 'CANCELLED') {
    const label = o.status === 'RESTAURANT_REJECTED' ? 'Rad etildi' : o.status === 'PAYMENT_EXPIRED' || o.status === 'RESTAURANT_EXPIRED' ? 'Vaqt ötdi' : 'Bekor';
    return [
      ...all.filter(s => s.done).map((s): TrackStep => ({ key: s.key, label: s.label, at: iso(s.at), state: 'DONE' })),
      { key: 'CLOSED', label, at: iso(o.rejectedAt ?? o.cancelledAt), state: 'CANCELLED' },
    ];
  }
  const last = all.reduce((n, s, i) => (s.done ? i : n), 0);
  return all.map((s, i): TrackStep => ({
    key: s.key, label: s.label, at: i <= last ? iso(s.at) : null,
    state: stage === 'DELIVERED' || i < last ? 'DONE' : i === last ? 'CURRENT' : 'FUTURE',
  }));
}

/** The order's steps in time order, from the timestamps the order and its taxi dispatches keep. */
export function stepsOf(o: Pick<Row, 'createdAt' | 'acceptedAt' | 'paymentVerifiedAt' | 'readyAt' | 'selfDeliveredAt' | 'pickedUpAt' | 'customerReceivedAt'
  | 'cancelledAt' | 'cancelReason' | 'rejectedAt' | 'rejectReason' | 'taxiDispatches' | 'payment' | 'prepChosenAt' | 'courierDeliveries' | 'events'> & { createdByAdminTelegramId?: string | null }): TodayOrderStep[] {
  const out: Array<{ at: Date; text: string }> = [{ at: o.createdAt, text: o.createdByAdminTelegramId ? 'Buyurtma tuşdi (admin tuzgan)' : 'Buyurtma tuşdi' }];
  const add = (at: Date | null | undefined, text: string) => { if (at) out.push({ at, text }); };
  add(o.acceptedAt, 'Restoran qabul qildi');
  if (o.payment?.method !== 'CASH') add(o.paymentVerifiedAt, 'Tölov tasdiqlandi');
  if (o.payment?.method !== 'CASH') add(o.prepChosenAt, 'Restoran qabul qildi');
  add(o.readyAt, 'Restoran «Tayyor» bosdi');
  for (const d of o.taxiDispatches) {
    const who = d.taxiCompany.name;
    add(d.acceptedAt, `${who} qabul qildi`);
    add(d.dispatchedAt, `${who}: haydovçi yuborildi`);
    add(d.deliveredAt, `${who}: yetkazildi deb tasdiqladi`);
    if (!d.acceptedAt && (d.status === 'DECLINED' || d.status === 'CANCELLED')) out.push({ at: o.readyAt ?? o.createdAt, text: `${who} rad etdi yoki bekor böldi` });
  }
  for (const d of o.courierDeliveries) {
    const who = d.courier?.name ?? 'Kuryer';
    add(d.assignedAt, `${who} (DS Kuryer) oldi`);
    add(d.pickedUpAt, `${who}: taomni oldi`);
    add(d.deliveredAt, `${who}: yetkazdi`);
  }
  for (const e of o.events) if (e.action === ADDRESS_CHANGED) add(e.createdAt, `Manzil özgardi (${e.actorType === 'COURIER' ? 'kuryer' : 'admin'} belgiladi)`);
  add(o.selfDeliveredAt, 'Restoran özi yetkazdi');
  add(o.pickedUpAt, 'Mijoz restorandan olib ketdi');
  add(o.customerReceivedAt, 'Mijoz «Oldim» bosdi');
  add(o.rejectedAt, `Restoran rad etdi${reasonText(o.rejectReason)}`);
  add(o.cancelledAt, `Bekor qilindi${reasonText(o.cancelReason)}`);
  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).map(s => ({ at: s.at.toISOString(), text: s.text }));
}

export async function mapOrderRows(rows: Row[]): Promise<TodayOrderView[]> {
  if (rows.length === 0) return [];
  // How many DELIVERED orders each customer had before this one (owner 2026-12-21: rejected, expired and unfinished ones do not count; 0 = first order).
  const customerIds = [...new Set(rows.map(r => r.customerId))];
  const history = await db.order.findMany({
    where: { ...REAL, customerId: { in: customerIds }, status: { in: [...DELIVERED] } },
    select: { customerId: true, createdAt: true },
  });
  // Never throws and is cached, so a list of 30 cards costs a few milliseconds.
  const roads = await Promise.all(rows.map(o => drivingMeters(o.restaurant.pickupLat, o.restaurant.pickupLng, o.deliveryLat, o.deliveryLng)));
  return rows.map((o, i) => {
    const lastDispatch = o.taxiDispatches[o.taxiDispatches.length - 1];
    const taxiDelivered = o.taxiDispatches.find(d => d.deliveredAt);
    const restaurantDone = o.selfDeliveredAt ?? o.pickedUpAt;
    const courier = o.courierDeliveries[0];
    return {
      code: o.code,
      createdAt: o.createdAt.toISOString(),
      status: o.status,
      stage: stageOf(o.status),
      restaurantId: o.restaurantId,
      restaurantName: o.restaurant.name,
      restaurantPhone: o.restaurant.pickupPhone,
      restaurantPhone2: o.restaurant.pickupPhone2,
      totalSom: effectiveTotalSom(o),
      shortage: shortageView(o.shortages),
      paid: isPaid(o),
      accepted: isAccepted(o),
      track: trackOf(o),
      closeReason: closeReasonOf(o),
      openTicketId: o.supportTickets[0]?.id ?? null,
      paymentMethod: o.payment?.method ?? null,
      items: o.items,
      customer: {
        name: o.customer.displayName,
        phone: o.phoneSnapshot ?? o.customer.phone,
        telegramUserId: o.customer.telegramUserId,
        channel: channelOf(o.customer.telegramUserId, o.customer._count.guestSessions),
        earlierOrders: history.filter(h => h.customerId === o.customerId && h.createdAt < o.createdAt).length,
      },
      delivery: {
        mode: o.deliveryMode,
        address: o.addressText,
        lat: o.deliveryLat,
        lng: o.deliveryLng,
        taxiCompany: lastDispatch?.taxiCompany.name ?? o.taxiCompany?.name ?? null,
        courierName: courier?.courier?.name ?? null,
        confirmedBy: taxiDelivered ? 'TAXI' : o.courierDeliveredAt ?? courier?.deliveredAt ? 'COURIER' : restaurantDone ? 'RESTAURANT' : null,
        deliveredAt: iso(deliveredAtOf(o)),
        customerReceivedAt: iso(o.customerReceivedAt),
        roadM: roads[i] ?? null,
        canChangeAddress: o.createdViaBot && !o.isDemo && canChangeAddress({ ...o, taxi: lastDispatch ?? null }),
      },
      adminActions: adminActionsFor({
        ...o,
        refund: o.refundRequests[0] ?? null,
        taxi: lastDispatch ?? null,
        courier: courier ? { status: courier.status, courierId: courier.courierId } : null,
      }),
      rating: o.rating?.stars ?? null,
      tickets: o._count.supportTickets,
      steps: stepsOf(o),
    };
  });
}

export async function todayOrders(from: Date): Promise<TodayOrderView[]> {
  return mapOrderRows(await loadRows({ createdAt: { gte: from } }));
}

/** Every unfinished order, also one placed before midnight: an order must not disappear from the home screen because the day changed. */
export async function activeOrders(now: Date): Promise<TodayOrderView[]> {
  return mapOrderRows(await loadRows({
    status: { notIn: [...DELIVERED, ...CANCELLED] },
    createdAt: { gte: new Date(now.getTime() - ACTIVE_DAYS * 86_400_000) },
  }));
}
