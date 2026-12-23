import type { Prisma, TaxiDispatchStatus } from '@prisma/client';
import { db } from '../../lib/db.js';
import { doorSom, dsPaysDriver } from '../courier/door-fare.js';
import type { LandmarkPoint } from '../landmarks/geo.js';
import { activeLandmarks, landmarkNote } from '../landmarks/service.js';
import { distanceText, drivingMeters } from '../orders/driving.js';
import { completeDelivery, markTaxiArrived, respondToTaxi, taxiDispatchDetails } from '../taxi/service.js';
import type { OperatorAction } from '../taxi/workflow.js';
import { actOnTaxiDemo, demoRequestView, getTaxiDemoRequest, listTaxiDemoRequests } from './demo.js';

/** What the DS Taxi app shows. Everything is scoped to the signed-in company; the dispatch id alone never grants access. */
export const ACTIVE_STATUSES: TaxiDispatchStatus[] = ['REQUESTED', 'ACCEPTED', 'CANCELLATION_PENDING', 'NEEDS_HELP', 'ASSIGNED'];
const HISTORY_STATUSES: TaxiDispatchStatus[] = ['DELIVERED', 'DECLINED', 'CANCELLED'];
/** The app rings until the operator answers these: a new request, a late one that must be clarified, one the system could not deliver. */
const ATTENTION: TaxiDispatchStatus[] = ['REQUESTED', 'CANCELLATION_PENDING', 'NEEDS_HELP'];
export type AppAction = 'ACCEPT' | 'SENT' | 'NO_TAXI' | 'DELIVERED' | 'ARRIVED';

const ACTIONS: Partial<Record<TaxiDispatchStatus, AppAction[]>> = {
  REQUESTED: ['ACCEPT', 'NO_TAXI'],
  ACCEPTED: ['SENT', 'NO_TAXI'],
  CANCELLATION_PENDING: ['SENT', 'NO_TAXI'],
  NEEDS_HELP: ['SENT', 'NO_TAXI'],
  ASSIGNED: ['DELIVERED'],
};

export const ERRORS: Record<string, string> = {
  TAKSI_OPERATOR_RUXSAT_YOQ: 'Ruxsat yo‘q.',
  TAKSI_SOROVI_TOPILMADI: 'So‘rov topilmadi.',
  TAKSI_SOROVI_ESKIRGAN: 'Bu amal eskirgan. Ro‘yxatni yangilang.',
  TAKSI_HALI_YUBORILMAGAN: 'Avval „Taksi yuborildi“ni bosing — haydovchi yuborilmagan so‘rov yetkazildi deb belgilanmaydi.',
  BUYURTMA_HALI_TAYYOR_EMAS: 'Taom hali tayyor emas. Restoran „Tayyor“ni belgilagandan keyin tasdiqlang.',
  BUYURTMA_BEKOR_QILINGAN: 'Buyurtma bekor qilingan, yetkazishni tasdiqlab bo‘lmaydi.',
  QAYTARISH_JARAYONIDA: 'Bu buyurtma bo‘yicha pulni qaytarish jarayoni bor, yetkazishni tasdiqlab bo‘lmaydi.',
  TOLOV_TASDIQLANMAGAN: 'Buyurtma to‘lovi tasdiqlanmagan.',
  BUYURTMA_YETKAZISH_UCHUN_FAOL_EMAS: 'Buyurtma yetkazish uchun faol emas.',
};

const include = {
  order: { select: {
    code: true, status: true, addressText: true, deliveryLat: true, deliveryLng: true, phoneSnapshot: true, totalSom: true, taxiFareSom: true, fareOnCardSom: true, courierFeeSom: true,
    prepMinutes: true, preparingStartedAt: true, readyAt: true, paymentIsTest: true,
    restaurant: { select: { name: true, pickupAddress: true, pickupPhone: true, pickupLat: true, pickupLng: true } },
    payment: { select: { method: true } },
    courierDeliveries: { where: { status: 'FALLBACK_TAXI' }, select: { id: true }, take: 1 },
  } },
} satisfies Prisma.TaxiDispatchInclude;
type Row = Omit<Prisma.TaxiDispatchGetPayload<{ include: typeof include }>, 'order'> & {
  order: Omit<Prisma.TaxiDispatchGetPayload<{ include: typeof include }>['order'], 'courierDeliveries'> & {
    courierDeliveries?: Array<{ id: string }>;
  };
};

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** 23000 -> "23 000 so‘m" */
const somText = (n: number): string => `${String(n).replace(/\B(?=(\d{3})+$)/g, ' ')} so‘m`;

export async function toRequestView(d: Row, landmarks?: readonly LandmarkPoint[]) {
  const o = d.order;
  // The distance and the nearest landmark are added to the address text, so the installed taxi apps (phone and Windows) show them without any change.
  const roadM = await drivingMeters(o.restaurant.pickupLat, o.restaurant.pickupLng, o.deliveryLat, o.deliveryLng);
  const note = landmarkNote(o.deliveryLat, o.deliveryLng, landmarks);
  const estimatedReadyAt: Date | null = null; // no preparation time is promised any more (2026-10-27): the driver goes by the "Tayyor" signal
  const ready = o.status === 'READY';
  // The price for this way (km tariff, frozen at checkout; a DS courier order that fell to the taxi keeps the courier fee the customer agreed to).
  // In the text too: the installed taxi apps show it without an update.
  const fareSom = (o.courierDeliveries?.length ?? 0) > 0 && o.courierFeeSom ? o.courierFeeSom : o.taxiFareSom ?? null;
  // The way is on the customer's card: DS pays the driver. After an address change a difference may be left for the customer to hand over.
  const doorPart = fareSom !== null && o.fareOnCardSom != null ? doorSom(o, fareSom) : 0;
  const dsPays = dsPaysDriver(o, (o.courierDeliveries?.length ?? 0) > 0), dsPaysTaxi = dsPays && doorPart === 0;
  const fareLine = fareSom === null ? null : `💰 Yetkazish haqi: ${somText(fareSom)}`;
  const baseAddress = [fareLine, o.addressText, roadM === null ? null : `🚗 Restorandan mashina yo‘li: ${distanceText(roadM)}`, note].filter(Boolean).join('\n');
  const partNote = `💳 Mijozdan faqat ${somText(doorPart)} oling, qolganini DS to‘laydi`;
  const address = dsPaysTaxi ? `${baseAddress}\n💳 Yo‘l haqini DS to‘laydi — mijozdan pul olmang` : doorPart > 0 ? `${baseAddress}\n${partNote}` : baseAddress;
  return {
    id: d.id,
    orderCode: o.code,
    status: d.status,
    attention: ATTENTION.includes(d.status),
    attemptNo: d.attemptNo,
    createdAt: d.createdAt.toISOString(),
    sentAt: iso(d.sentAt),
    answerBy: d.status === 'REQUESTED' ? iso(d.expiresAt) : null,
    updatedAt: d.updatedAt.toISOString(),
    deliveredAt: iso(d.deliveredAt),
    isTest: o.paymentIsTest,
    restaurant: { name: o.restaurant.name, address: o.restaurant.pickupAddress ?? null, phone: o.restaurant.pickupPhone ?? null },
    delivery: { address, lat: o.deliveryLat, lng: o.deliveryLng, customerPhone: o.phoneSnapshot ?? null },
    food: { ready, status: o.status, prepMinutes: null, estimatedReadyAt: iso(estimatedReadyAt), readyAt: iso(o.readyAt), totalSom: o.totalSom },
    // CASH: the driver pays the restaurant `payRestaurantSom` at pickup and collects it from the customer; CARD: already paid, nothing to pay.
    payment: o.payment?.method === 'CASH'
      ? { method: 'CASH' as const, payRestaurantSom: o.totalSom }
      : { method: 'CARD' as const, payRestaurantSom: 0, ...(dsPaysTaxi ? { dsPaysTaxi: true } : {}) },
    actions: ACTIONS[d.status] ?? [],
    // Not in `actions`: the installed apps would show an unknown action as a raw "ARRIVED" button. The new app draws its own button from these two.
    canArrive: d.status === 'ASSIGNED' && ready && d.arrivedAt === null,
    arrivedAt: iso(d.arrivedAt),
    /** For the new app, which draws them itself. Absent price = the operator names it, as before. */
    fare: { som: doorPart > 0 ? doorPart : fareSom, roadM, paidBy: dsPaysTaxi ? 'DS' as const : 'CUSTOMER' as const, address: [o.addressText, note, doorPart > 0 ? partNote : null].filter(Boolean).join('\n') },
    deliverBlockedReason: d.status === 'ASSIGNED' && !ready ? ERRORS.BUYURTMA_HALI_TAYYOR_EMAS! : null,
  };
}
export type TaxiRequestView = Awaited<ReturnType<typeof toRequestView>>;

export async function listRequests(companyId: string, now = new Date()) {
  const [active, history] = await Promise.all([
    db.taxiDispatch.findMany({ where: { taxiCompanyId: companyId, status: { in: ACTIVE_STATUSES } }, include, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 50 }),
    db.taxiDispatch.findMany({
      where: { taxiCompanyId: companyId, status: { in: HISTORY_STATUSES }, updatedAt: { gte: new Date(now.getTime() - 24 * 3_600_000) } },
      include, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: 30,
    }),
  ]);
  // An admin "sinov" request (taxi-app/demo.ts) is shown next to the real ones, oldest first, and never reaches the history list.
  const demo = (await listTaxiDemoRequests(companyId, now)).map(d => demoRequestView(d, now));
  const landmarks = await activeLandmarks().catch(() => []); // a failure to read landmarks must never hide the requests
  const [open, closed] = await Promise.all([active, history].map(list => Promise.all(list.map(d => toRequestView(d, landmarks)))));
  const shown = [...open!, ...demo].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { serverNow: now.toISOString(), active: shown, history: closed! };
}

export async function getRequest(companyId: string, dispatchId: string): Promise<TaxiRequestView | null> {
  const row = await db.taxiDispatch.findFirst({ where: { id: dispatchId, taxiCompanyId: companyId }, include });
  if (row) return toRequestView(row, await activeLandmarks().catch(() => []));
  const demo = await getTaxiDemoRequest(companyId, dispatchId);
  return demo ? demoRequestView(demo) : null;
}

export class TaxiAppError extends Error {
  constructor(readonly code: string, readonly status: number) { super(ERRORS[code] ?? code); }
}

/** One operator answer. The same state machine as the Telegram buttons (respondToTaxi / completeDelivery), authorized by the session's company. */
export async function act(companyId: string, dispatchId: string, action: AppAction) {
  // An admin "sinov" request has its own tiny state machine: it never reaches respondToTaxi / completeDelivery (no order, no commission, no history).
  const demo = await getTaxiDemoRequest(companyId, dispatchId);
  if (demo) {
    if (action === 'ARRIVED') return { changed: false, finalStatus: demo.status, fallbackCompany: null, request: demoRequestView(demo) as TaxiRequestView | null };
    const r = await actOnTaxiDemo(demo, action);
    return { changed: r.changed, finalStatus: r.finalStatus, fallbackCompany: null, request: r.request as TaxiRequestView | null };
  }
  const known = await taxiDispatchDetails('', dispatchId, companyId);
  if (!known) throw new TaxiAppError('TAKSI_SOROVI_TOPILMADI', 404); // another company's request looks exactly like a missing one
  const actor = { actorTelegramId: `app:${companyId}`, actorCompanyId: companyId, dispatchId };
  try {
    if (action === 'DELIVERED') {
      const r = await completeDelivery(actor);
      return { changed: r.changed, finalStatus: 'DELIVERED' as const, fallbackCompany: null, request: await getRequest(companyId, dispatchId) };
    }
    if (action === 'ARRIVED') {
      const r = await markTaxiArrived(actor);
      return { changed: r.changed, finalStatus: 'ASSIGNED' as const, fallbackCompany: null, request: await getRequest(companyId, dispatchId) };
    }
    const r = await respondToTaxi({ ...actor, action: action as OperatorAction });
    return { changed: r.changed, finalStatus: r.finalStatus, fallbackCompany: r.fallbackCompany, request: await getRequest(companyId, dispatchId) };
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code in ERRORS) throw new TaxiAppError(code, code === 'TAKSI_OPERATOR_RUXSAT_YOQ' ? 403 : 409);
    throw err;
  }
}
