import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { notifyAdmins } from '../admin-platform/service.js';
import { escapeHtml } from '../legal/pages.js';
import { isPaymentCleared } from '../payment/status.js';
import { WHOLE_REFUND } from '../refunds/workflow.js';
import { isSupportAdmin } from '../support/service.js';
import { mapLinks } from '../taxi/map-links.js';
import { ADDRESS_CHANGED } from './address-event.js';
import { doorSom } from './door-fare.js';
import { distanceMeters, isValidPoint, type LatLng } from './geo.js';
import { dsShareSom } from './pricing.js';
import { kmFare, kmLeg } from './quote.js';
import { SUSPICIOUS_DISTANCE_M } from './runtime-rules.js';
import { loadCourierSettings } from './settings.js';

/**
 * "Manzil o'zgardi" (owner decision 2026-12-23): the customer calls the courier to another place. The courier (or, for a taxi, the
 * administrator) only marks the place; the server names the price:
 *  - nobody reached the old address yet: restaurant -> new address, like a new order;
 *  - the old address was reached: what was already owed + the road from there to the new address (no second minimum).
 * A price already on the card stays there: the customer hands over only the difference (nothing when the new way is cheaper; the administrator is
 * told how much was paid too much). A zone price on the card (no tariff) or a place without a known road is refused, never guessed.
 */
export { ADDRESS_CHANGED };
export type AddressActor = { kind: 'COURIER'; courierId: string; deliveryId: string } | { kind: 'ADMIN'; adminTelegramId: string; code: string };
export interface AddressChangeInput {
  actor: AddressActor;
  lat: number;
  lng: number;
  /** Administrator only: the driver already stood at the old address (a taxi operator does not always report it). Default: what the system knows. */
  arrived?: boolean | undefined;
}
export interface AddressPrice { oldSom: number | null; newSom: number; arrived: boolean; roadM: number; collectSom: number;
  /** Already paid by card for the way; null = nothing, the whole price is paid at the door. */
  onCardSom: number | null }

export class AddressChangeError extends Error {
  constructor(code: string, readonly currentSom?: number) { super(code); }
}

type Tx = Prisma.TransactionClient;
const OPEN_REFUND = ['REQUESTED', 'APPROVED', 'SENT', 'DISPUTED'];
const OPEN_COURIER = ['SEARCHING', 'OFFERED', 'ASSIGNED', 'PICKED_UP'];
const OPEN_TAXI = ['SCHEDULED', 'SENDING', 'REQUESTED', 'ACCEPTED', 'NEEDS_HELP', 'ASSIGNED'];

const orderSelect = {
  id: true, code: true, status: true, isDemo: true, deliveryMode: true, deliveryPreference: true, totalSom: true,
  addressText: true, deliveryLat: true, deliveryLng: true, taxiFareSom: true, fareOnCardSom: true, courierFeeSom: true, courierDsShareSom: true, customerReceivedAt: true,
  restaurant: { select: { name: true, pickupLat: true, pickupLng: true } },
  payment: { select: { method: true, status: true } },
  refundRequests: { where: WHOLE_REFUND, select: { status: true } },
  taxiDispatches: { orderBy: { attemptNo: 'desc' }, take: 1, select: { id: true, status: true, arrivedAt: true } },
  courierDeliveries: {
    where: { status: { in: OPEN_COURIER } }, orderBy: { createdAt: 'desc' }, take: 1,
    select: { id: true, status: true, courierId: true, arrivedAt: true, arrivedLat: true, arrivedLng: true, deliveryFeeSom: true, dsShareSom: true, foodCashSom: true, feeCashSom: true, courier: { select: { name: true } } },
  },
  events: { where: { action: ADDRESS_CHANGED }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { details: true } },
} satisfies Prisma.OrderSelect;
type OrderRow = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

/** The part of the order the rule below needs; admin-today selects the same fields. */
export type AddressChangeable = Pick<OrderRow, 'status' | 'deliveryMode' | 'deliveryPreference' | 'customerReceivedAt'>
  & { payment: { status: string } | null; refundRequests: Array<{ status: string }>; taxi: { status: string } | null };

/** Paid, still being cooked or carried by a taxi / DS courier. An order the restaurant may yet bring on foot has no driver to redirect. */
export function canChangeAddress(o: AddressChangeable): boolean {
  if (!['PREPARING', 'READY'].includes(o.status) || o.customerReceivedAt || !isPaymentCleared(o.payment?.status)) return false;
  if (o.refundRequests.some(r => OPEN_REFUND.includes(r.status))) return false;
  if (o.deliveryMode === 'COURIER') return true;
  return o.deliveryMode === 'TAXI' && (o.taxi ? OPEN_TAXI.includes(o.taxi.status) : o.deliveryPreference !== 'WALK_OK');
}

interface Turn { som: number; shareSom: number; at: LatLng }
/** The last old address somebody actually reached: that way is owed whatever happens afterwards. */
function lastReached(o: OrderRow): Turn | null {
  for (const e of o.events) {
    const d = e.details as { arrived?: boolean; from?: { lat?: number; lng?: number; som?: number; shareSom?: number } } | null;
    const f = d?.from;
    if (d?.arrived === true && typeof f?.lat === 'number' && typeof f.lng === 'number' && typeof f.som === 'number') return { som: f.som, shareSom: f.shareSom ?? 0, at: [f.lat, f.lng] };
  }
  return null;
}

/**
 * Did the courier stand at the old address? The customer often names the right place by phone, the courier drives straight there and presses
 * "Yetib keldim": the wrong pin was never visited and its way is not owed. Without GPS of that tap the button is believed.
 */
function reachedOld(o: OrderRow): boolean {
  const d = o.courierDeliveries[0];
  if (!d?.arrivedAt) return false;
  if (d.arrivedLat === null || d.arrivedLng === null || o.deliveryLat === null || o.deliveryLng === null) return true;
  return distanceMeters([d.arrivedLat, d.arrivedLng], [o.deliveryLat, o.deliveryLng]) <= SUSPICIOUS_DISTANCE_M;
}

const same = (a: number | null, b: number): boolean => a !== null && Math.abs(a - b) < 1e-6;

async function locate(tx: Tx, actor: AddressActor): Promise<string> {
  if (actor.kind === 'COURIER') {
    const d = await tx.courierDelivery.findUnique({ where: { id: actor.deliveryId }, select: { orderId: true, courierId: true } });
    if (!d) throw new Error('YETKAZISH_TOPILMADI');
    if (d.courierId !== actor.courierId) throw new Error('KURYER_RUXSAT_YOQ');
    return d.orderId;
  }
  if (!isSupportAdmin(actor.adminTelegramId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const o = await tx.order.findUnique({ where: { code: actor.code }, select: { id: true, createdViaBot: true, isDemo: true } });
  if (!o || !o.createdViaBot || o.isDemo) throw new AddressChangeError('BUYURTMA_TOPILMADI');
  return o.id;
}

/** The order as it is now (locked by the caller when it is about to be written), after every "may he do this" check. */
async function loadAllowed(tx: Tx, orderId: string, actor: AddressActor): Promise<OrderRow> {
  const o = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: orderSelect });
  const d = o.courierDeliveries[0] ?? null;
  if (actor.kind === 'COURIER' && (d?.id !== actor.deliveryId || d.courierId !== actor.courierId || !['ASSIGNED', 'PICKED_UP'].includes(d.status))) throw new Error('YETKAZISH_ESKIRGAN');
  if (o.isDemo || !canChangeAddress({ ...o, taxi: o.taxiDispatches[0] ?? null })) throw new AddressChangeError('MANZIL_OZGARMAYDI');
  const onCard = o.fareOnCardSom !== null ? false : d ? d.deliveryFeeSom > 0 && d.feeCashSom === 0 : o.payment?.method !== 'CASH' && o.taxiFareSom === null && (o.courierFeeSom ?? 0) > 0;
  if (onCard) throw new AddressChangeError('HAQ_KARTADA_TOLANGAN');
  return o;
}

const currentSom = (o: OrderRow): number | null => o.courierDeliveries[0]?.deliveryFeeSom ?? o.courierFeeSom ?? o.taxiFareSom;
const collectOf = (o: OrderRow, waySom: number): number => (o.courierDeliveries[0]?.foodCashSom ?? (o.payment?.method === 'CASH' ? o.totalSom : 0)) + doorSom(o, waySom);

async function priceOf(tx: Tx, o: OrderRow, input: AddressChangeInput): Promise<AddressPrice & { shareSom: number; oldShareSom: number }> {
  const to: LatLng = [input.lat, input.lng];
  const d = o.courierDeliveries[0] ?? null, taxi = o.taxiDispatches[0] ?? null;
  const oldSom = currentSom(o), oldShareSom = d?.dsShareSom ?? o.courierDsShareSom ?? 0;
  const known = o.deliveryMode === 'COURIER' ? reachedOld(o) : taxi?.status === 'ASSIGNED' && taxi.arrivedAt !== null;
  const arrived = input.actor.kind === 'ADMIN' ? input.arrived ?? known : known;
  // Nobody can have reached the old address before the food left the restaurant.
  if (arrived && (o.deliveryMode === 'COURIER' ? d?.status !== 'PICKED_UP' : taxi?.status !== 'ASSIGNED')) throw new AddressChangeError('HALI_YOLGA_CHIQMAGAN');
  const { sharePercent } = await loadCourierSettings(tx);
  const turn: Turn | null = arrived
    ? oldSom !== null && o.deliveryLat !== null && o.deliveryLng !== null ? { som: oldSom, shareSom: oldShareSom, at: [o.deliveryLat, o.deliveryLng] } : null
    : lastReached(o);
  if (arrived && !turn) throw new AddressChangeError('YANGI_NARX_YOQ');
  const fare = turn ? await kmLeg(tx, turn.at, to) : await kmFare(tx, o.restaurant, { lat: to[0], lng: to[1] });
  if (!fare) throw new AddressChangeError('YANGI_NARX_YOQ');
  const newSom = (turn?.som ?? 0) + fare.som;
  return {
    oldSom, newSom, arrived, roadM: fare.roadM, collectSom: collectOf(o, newSom), onCardSom: o.fareOnCardSom, oldShareSom,
    shareSom: (turn?.shareSom ?? 0) + dsShareSom(fare.baseSom, sharePercent),
  };
}

const publicPrice = (p: AddressPrice): AddressPrice => ({ oldSom: p.oldSom, newSom: p.newSom, arrived: p.arrived, roadM: p.roadM, collectSom: p.collectSom, onCardSom: p.onCardSom });

/** What the new place would cost. Changes nothing. */
export async function previewAddressChange(input: AddressChangeInput): Promise<AddressPrice> {
  if (!isValidPoint(input.lat, input.lng)) throw new Error('NUQTA_NOTOGRI');
  return db.$transaction(async tx => publicPrice(await priceOf(tx, await loadAllowed(tx, await locate(tx, input.actor), input.actor), input)));
}

/**
 * Moves the order to the new place at the price the customer agreed to. `expectedSom` = the price the courier read out: when it is no longer
 * the price, nothing changes and the new one comes back. A repeated tap (same place, same price) changes nothing and succeeds.
 */
export async function changeAddress(input: AddressChangeInput & { expectedSom: number; note?: string | undefined }): Promise<{ changed: boolean; newSom: number }> {
  if (!isValidPoint(input.lat, input.lng)) throw new Error('NUQTA_NOTOGRI');
  const { actor } = input;
  const done = await db.$transaction(async tx => {
    const orderId = await locate(tx, actor);
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
    const o = await loadAllowed(tx, orderId, actor);
    const before = currentSom(o);
    if (o.events.length > 0 && same(o.deliveryLat, input.lat) && same(o.deliveryLng, input.lng) && before === input.expectedSom) return { changed: false as const, newSom: before };
    const p = await priceOf(tx, o, input);
    if (p.newSom !== input.expectedSom) throw new AddressChangeError('NARX_OZGARDI', p.newSom);

    const note = input.note?.replace(/\s+/g, ' ').trim();
    const addressText = note ? `Yangi manzil: ${note}` : 'Yangi manzil (xaritada belgilangan)';
    const d = o.courierDeliveries[0] ?? null, taxi = o.taxiDispatches[0] ?? null;
    await tx.order.update({ where: { id: o.id }, data: {
      addressText, deliveryLat: input.lat, deliveryLng: input.lng, taxiFareSom: p.newSom,
      ...(o.deliveryMode === 'COURIER' || o.courierFeeSom !== null ? { courierFeeSom: p.newSom, courierDsShareSom: p.shareSom } : {}),
    } });
    // He is on the way again: "Manzilga yetdim", the 10 minutes of waiting and the customer's "at the door" screen start over at the new place.
    if (d) await tx.courierDelivery.update({ where: { id: d.id }, data: { deliveryFeeSom: p.newSom, dsShareSom: p.shareSom, feeCashSom: doorSom(o, p.newSom), arrivedAt: null, arrivedLat: null, arrivedLng: null } });
    if (o.deliveryMode === 'TAXI' && taxi?.arrivedAt) await tx.taxiDispatch.update({ where: { id: taxi.id }, data: { arrivedAt: null, arrivedBy: null } });

    const details = {
      arrived: p.arrived, roadM: p.roadM, onCardSom: o.fareOnCardSom,
      from: { address: o.addressText, lat: o.deliveryLat, lng: o.deliveryLng, som: p.oldSom, shareSom: p.oldShareSom },
      to: { address: addressText, lat: input.lat, lng: input.lng, som: p.newSom, shareSom: p.shareSom },
    };
    await tx.orderEvent.create({ data: {
      orderId: o.id, actorTelegramId: actor.kind === 'COURIER' ? actor.courierId : `admin:${actor.adminTelegramId}`, actorType: actor.kind,
      action: ADDRESS_CHANGED, fromStatus: o.status, toStatus: o.status, details,
    } });
    if (actor.kind === 'ADMIN') {
      await tx.adminAuditEvent.create({ data: { actorId: actor.adminTelegramId, action: 'ORDER_ADDRESS_CHANGED', targetType: 'Order', targetId: o.id, details: { code: o.code, ...details } } });
    }
    return { changed: true as const, newSom: p.newSom, code: o.code, restaurant: o.restaurant.name, who: actor.kind === 'COURIER' ? `kuryer ${d?.courier?.name ?? ''}`.trim() : 'admin', details };
  });
  if (done.changed) await notifyAdmins(adminText(done)).catch(() => undefined);
  return { changed: done.changed, newSom: done.newSom };
}

const som = (n: number | null): string => (n === null ? 'narxsiz' : `${String(n).replace(/\B(?=(\d{3})+$)/g, ' ')} so‘m`);
interface Told { code: string; restaurant: string; who: string; details: { arrived: boolean; onCardSom: number | null; from: { address: string; lat: number | null; lng: number | null; som: number | null }; to: { address: string; lat: number; lng: number; som: number } } }
function adminText(t: Told): string {
  const place = (x: { address: string; lat: number | null; lng: number | null }): string => {
    const link = mapLinks(x.lat, x.lng)?.yandex;
    return escapeHtml(x.address) + (link ? ` (<a href="${escapeHtml(link)}">xarita</a>)` : '');
  };
  const { from, to, arrived, onCardSom } = t.details;
  return [
    `📍 <b>Manzil o‘zgardi</b> #${escapeHtml(t.code)}, ${escapeHtml(t.restaurant)}`,
    `Kim o‘zgartirdi: ${escapeHtml(t.who)}`,
    `Eski: ${place(from)}`, `Yangi: ${place(to)}`,
    `Yo‘l haqi: ${som(from.som)} → <b>${som(to.som)}</b>${arrived ? ' (eski manzilga borib bo‘lgan)' : ''}`,
    ...(onCardSom === null ? [] : to.som > onCardSom ? [`Kartada to‘langan: ${som(onCardSom)}. Eshik oldida olinadi: <b>${som(to.som - onCardSom)}</b>`]
      : to.som < onCardSom ? [`Kartada ${som(onCardSom)} to‘langan, ${som(onCardSom - to.som)} ortiqcha: mijozga qaytarish kerak bo‘lishi mumkin.`] : ['Yo‘l haqi kartada to‘langan.']),
  ].join('\n');
}
