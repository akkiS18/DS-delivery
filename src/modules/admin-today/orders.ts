import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';

/**
 * DS Admin "Bugun": each of today's real orders with who ordered, what, from which channel, who delivered it and when each step happened.
 * READ-ONLY. Uses only Order / Payment / TaxiDispatch / Customer / GuestSession / rating / ticket columns that every production release has
 * (no courier columns), so it can ship on its own.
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

export interface TodayOrderView {
  code: string;
  createdAt: string;
  status: string;
  stage: OrderStage;
  restaurantName: string;
  totalSom: number;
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
    /** Who confirmed the hand-over: TAXI (operator), RESTAURANT (walked / picked up), null = not confirmed yet. */
    confirmedBy: 'TAXI' | 'RESTAURANT' | null;
    deliveredAt: string | null;
    /** The customer pressed "Oldim" in the app. */
    customerReceivedAt: string | null;
  };
  rating: number | null;
  tickets: number;
  steps: TodayOrderStep[];
}

const DELIVERED = new Set(['COMPLETED', 'DELIVERY_ASSUMED']);
const CANCELLED = new Set(['CUSTOMER_CANCELLED', 'RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED', 'PAYMENT_EXPIRED', 'CANCELLED', 'FAILED']);
export const stageOf = (status: string): OrderStage => DELIVERED.has(status) ? 'DELIVERED' : CANCELLED.has(status) ? 'CANCELLED' : 'IN_PROGRESS';

/** Reasons as the restaurant/customer apps send them; anything unknown is shown as is. */
const REASON: Record<string, string> = {
  UNAVAILABLE: 'mahsulot tugagan', PRICE_CHANGED: 'narx özgargan', CLOSED: 'restoran yopiq', OTHER: 'boşqa sabab',
};
const reasonText = (r: string | null | undefined): string => (r ? ` (${REASON[r] ?? r})` : '');

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

export const ORDER_SELECT = {
  id: true, code: true, createdAt: true, status: true, totalSom: true, customerId: true, phoneSnapshot: true,
  addressText: true, deliveryLat: true, deliveryLng: true, deliveryMode: true,
  acceptedAt: true, paymentVerifiedAt: true, readyAt: true, selfDeliveredAt: true, pickedUpAt: true, customerReceivedAt: true,
  cancelledAt: true, cancelReason: true, rejectedAt: true, rejectReason: true,
  restaurant: { select: { name: true } },
  taxiCompany: { select: { name: true } },
  payment: { select: { method: true } },
  items: { where: { supersededAt: null }, orderBy: { id: 'asc' }, select: { name: true, quantity: true, subtotalSom: true } },
  taxiDispatches: {
    orderBy: { attemptNo: 'asc' },
    select: { attemptNo: true, status: true, acceptedAt: true, dispatchedAt: true, deliveredAt: true, taxiCompany: { select: { name: true } } },
  },
  customer: { select: { displayName: true, phone: true, telegramUserId: true, _count: { select: { guestSessions: true } } } },
  rating: { select: { stars: true } },
  _count: { select: { supportTickets: true } },
} satisfies Prisma.OrderSelect;

export type OrderHistoryRow = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;
type Row = OrderHistoryRow;

function loadRows(from: Date) {
  return db.order.findMany({
    where: { createdViaBot: true, paymentIsTest: false, isDemo: false, createdAt: { gte: from } },
    orderBy: { createdAt: 'desc' },
    take: ORDER_LIST_LIMIT,
    select: ORDER_SELECT,
  });
}

/** The order's steps in time order, from the timestamps the order and its taxi dispatches keep. */
export function stepsOf(o: Pick<Row, 'createdAt' | 'acceptedAt' | 'paymentVerifiedAt' | 'readyAt' | 'selfDeliveredAt' | 'pickedUpAt' | 'customerReceivedAt'
  | 'cancelledAt' | 'cancelReason' | 'rejectedAt' | 'rejectReason' | 'taxiDispatches' | 'payment'>): TodayOrderStep[] {
  const out: Array<{ at: Date; text: string }> = [{ at: o.createdAt, text: 'Buyurtma tuşdi' }];
  const add = (at: Date | null | undefined, text: string) => { if (at) out.push({ at, text }); };
  add(o.acceptedAt, 'Restoran qabul qildi');
  if (o.payment?.method !== 'CASH') add(o.paymentVerifiedAt, 'Tölov tasdiqlandi');
  add(o.readyAt, 'Restoran «Tayyor» bosdi');
  for (const d of o.taxiDispatches) {
    const who = d.taxiCompany.name;
    add(d.acceptedAt, `${who} qabul qildi`);
    add(d.dispatchedAt, `${who}: haydovçi yuborildi`);
    add(d.deliveredAt, `${who}: yetkazildi deb tasdiqladi`);
    if (!d.acceptedAt && (d.status === 'DECLINED' || d.status === 'CANCELLED')) out.push({ at: o.readyAt ?? o.createdAt, text: `${who} rad etdi yoki bekor böldi` });
  }
  add(o.selfDeliveredAt, 'Restoran özi yetkazdi');
  add(o.pickedUpAt, 'Mijoz restorandan olib ketdi');
  add(o.customerReceivedAt, 'Mijoz «Oldim» bosdi');
  add(o.rejectedAt, `Restoran rad etdi${reasonText(o.rejectReason)}`);
  add(o.cancelledAt, `Bekor qilindi${reasonText(o.cancelReason)}`);
  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).map(s => ({ at: s.at.toISOString(), text: s.text }));
}

export async function mapOrderRows(rows: Row[]): Promise<TodayOrderView[]> {
  if (rows.length === 0) return [];
  // How many real orders each customer placed before this one (0 = first order).
  const customerIds = [...new Set(rows.map(r => r.customerId))];
  const history = await db.order.findMany({
    where: { customerId: { in: customerIds }, createdViaBot: true, paymentIsTest: false, isDemo: false },
    select: { customerId: true, createdAt: true },
  });
  return rows.map(o => {
    const lastDispatch = o.taxiDispatches[o.taxiDispatches.length - 1];
    const taxiDelivered = o.taxiDispatches.find(d => d.deliveredAt);
    const restaurantDone = o.selfDeliveredAt ?? o.pickedUpAt;
    return {
      code: o.code,
      createdAt: o.createdAt.toISOString(),
      status: o.status,
      stage: stageOf(o.status),
      restaurantName: o.restaurant.name,
      totalSom: o.totalSom,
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
        confirmedBy: taxiDelivered ? 'TAXI' : restaurantDone ? 'RESTAURANT' : null,
        deliveredAt: iso(taxiDelivered?.deliveredAt ?? restaurantDone),
        customerReceivedAt: iso(o.customerReceivedAt),
      },
      rating: o.rating?.stars ?? null,
      tickets: o._count.supportTickets,
      steps: stepsOf(o),
    };
  });
}

export async function todayOrders(from: Date): Promise<TodayOrderView[]> {
  return mapOrderRows(await loadRows(from));
}
