import { db } from '../../lib/db.js';
import { isSupportAdmin } from '../support/service.js';
import { loadZoneData } from './admin.js';
import { runCourierDispatchCycle } from './dispatch.js';
import { OFFER_TIMEOUT_MS } from './dispatch-rules.js';
import { distanceMeters, type LatLng } from './geo.js';
import { dsShareSom, quoteCourier } from './pricing.js';
import { loadCourierSettings } from './settings.js';

export const DEFAULT_TEST_POINT: readonly [number, number] = [40.0324, 65.6692];
const DEFAULT_TEST_CUSTOMER_NAME = 'Sinov kuryer mijozi';
const DEFAULT_TEST_CUSTOMER_PHONE = '+998900000001';
const DEFAULT_TEST_ADDRESS = 'SINOV buyurtma — Ziyovuddin, Markaziy ko‘cha 12';
const DEFAULT_FOOD_SOM = 45_000;
const FALLBACK_FEE_SOM = 10_000;
const TOTAL_MIN_SOM = 1_000;
const TOTAL_MAX_SOM = 5_000_000;
const FEE_MIN_SOM = 1_000;
const FEE_MAX_SOM = 200_000;

export function isProdRealMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'production' || (env.BOT_PAYMENT_MODE?.trim() || 'MOCK') === 'REAL';
}

export function courierTestOrdersEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!isProdRealMode(env)) return true;
  return env.COURIER_APP_ENABLED === 'true';
}

export interface CreateCourierTestOrderInput {
  adminId: string;
  paymentMethod: 'CARD' | 'CASH';
  restaurantId?: string | null;
  totalSom?: number;
  deliveryFeeSom?: number | null;
  addressText?: string | null;
  courierId?: string | null;
  now?: Date;
  env?: NodeJS.ProcessEnv;
}

export interface CreateCourierTestOrderResult {
  ok: true;
  orderId: string;
  orderCode: string;
  deliveryId: string;
  deliveryStatus: string;
  paymentMethod: 'CARD' | 'CASH';
  totalSom: number;
  deliveryFeeSom: number;
  dsShareSom: number;
  restaurantName: string;
  offeredToName: string | null;
}

/**
 * Admin helper: creates a READY test COURIER order (no customer checkout or restaurant app needed)
 * so the owner can test DS Kuryer flows with only DS Admin + DS Kuryer apps (even while customer courier mode is OFF).
 * On production/REAL it requires COURIER_APP_ENABLED=true and stays strictly isolated from real money, taxi, and kitchens.
 */
export async function createCourierTestOrder(
  input: CreateCourierTestOrderInput,
): Promise<CreateCourierTestOrderResult> {
  if (!courierTestOrdersEnabled(input.env)) throw new Error('PRODDA_MUMKIN_EMAS');
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');

  const now = input.now ?? new Date();
  const totalSom = input.totalSom ?? DEFAULT_FOOD_SOM;
  if (!Number.isInteger(totalSom) || totalSom < TOTAL_MIN_SOM || totalSom > TOTAL_MAX_SOM) {
    throw new Error('SUMMA_NOTOGRI');
  }
  if (input.deliveryFeeSom !== undefined && input.deliveryFeeSom !== null) {
    if (!Number.isInteger(input.deliveryFeeSom) || input.deliveryFeeSom < FEE_MIN_SOM || input.deliveryFeeSom > FEE_MAX_SOM) {
      throw new Error('NARX_NOTOGRI');
    }
  }

  const restaurant = input.restaurantId
    ? await db.restaurant.findFirst({
        where: { id: input.restaurantId, isActive: true, NOT: { slug: { startsWith: 'arxiv-' } } },
        select: { id: true, name: true, pickupLat: true, pickupLng: true },
      })
    : await (async () => {
        const rows = await db.restaurant.findMany({
          where: { isActive: true, NOT: { slug: { startsWith: 'arxiv-' } } },
          orderBy: { name: 'asc' },
          select: { id: true, name: true, pickupLat: true, pickupLng: true },
        });
        return rows.find(r => r.pickupLat !== null && r.pickupLng !== null) ?? rows[0] ?? null;
      })();
  if (!restaurant) throw new Error('RESTORAN_TOPILMADI');

  let targetCourier: { id: string; isActive: boolean; lastLat: number | null; lastLng: number | null } | null = null;
  if (input.courierId) {
    targetCourier = await db.courier.findUnique({
      where: { id: input.courierId },
      select: { id: true, isActive: true, lastLat: true, lastLng: true },
    });
    if (!targetCourier) throw new Error('KURYER_TOPILMADI');
    if (!targetCourier.isActive) throw new Error('KURYER_FAOL_EMAS');
  }

  const [deliveryLat, deliveryLng]: LatLng =
    restaurant.pickupLat !== null && restaurant.pickupLng !== null
      ? [Number((restaurant.pickupLat + 0.0028).toFixed(6)), Number((restaurant.pickupLng + 0.0028).toFixed(6))]
      : [DEFAULT_TEST_POINT[0], DEFAULT_TEST_POINT[1]];

  const settings = await loadCourierSettings();
  let feeSom = input.deliveryFeeSom ?? null;
  if (feeSom === null) {
    const zoneData = await loadZoneData();
    const restPoint: LatLng | null =
      restaurant.pickupLat !== null && restaurant.pickupLng !== null ? [restaurant.pickupLat, restaurant.pickupLng] : null;
    const quote = quoteCourier({
      restaurant: restPoint,
      customer: [deliveryLat, deliveryLng],
      zones: zoneData.zones,
      prices: zoneData.prices,
      sharePercent: settings.sharePercent,
    });
    feeSom = quote.ok ? quote.priceSom : FALLBACK_FEE_SOM;
  }
  const shareSom = dsShareSom(feeSom, settings.sharePercent);

  const existingCust = await db.customer.findFirst({
    where: { displayName: DEFAULT_TEST_CUSTOMER_NAME, phone: DEFAULT_TEST_CUSTOMER_PHONE, telegramUserId: null },
    select: { id: true },
  });
  const customerId =
    existingCust?.id ??
    (
      await db.customer.create({
        data: { displayName: DEFAULT_TEST_CUSTOMER_NAME, phone: DEFAULT_TEST_CUSTOMER_PHONE },
        select: { id: true },
      })
    ).id;

  const isCash = input.paymentMethod === 'CASH';
  const address = input.addressText?.trim() || DEFAULT_TEST_ADDRESS;

  const created = await db.$transaction(async tx => {
    const order = await tx.order.create({
      data: {
        restaurantId: restaurant.id,
        customerId,
        phoneSnapshot: DEFAULT_TEST_CUSTOMER_PHONE,
        addressText: address,
        deliveryLat,
        deliveryLng,
        totalSom,
        deliveryMode: 'COURIER',
        deliveryPreference: 'COURIER',
        courierFeeSom: feeSom,
        courierDsShareSom: shareSom,
        status: 'READY',
        preparingStartedAt: now,
        readyAt: now,
        createdViaBot: true,
        paymentIsTest: true,
        isDemo: false,
        items: {
          create: [{ name: 'Sinov taom (kuryer testi)', unitSom: totalSom, quantity: 1, subtotalSom: totalSom }],
        },
      },
      select: { id: true, code: true },
    });

    await tx.payment.create({
      data: {
        orderId: order.id,
        restaurantId: restaurant.id,
        method: input.paymentMethod,
        status: isCash ? 'CASH_ACCEPTED' : 'CONFIRMED_MANUAL',
        amountTiyin: BigInt((isCash ? totalSom : totalSom + feeSom) * 100),
        isTest: true,
      },
    });

    const delivery = await tx.courierDelivery.create({
      data: {
        orderId: order.id,
        status: targetCourier ? 'OFFERED' : 'SEARCHING',
        deliveryFeeSom: feeSom,
        dsShareSom: shareSom,
        foodCashSom: isCash ? totalSom : 0,
        feeCashSom: isCash ? feeSom : 0,
        searchStartedAt: now,
      },
      select: { id: true },
    });

    if (targetCourier) {
      const distanceM =
        targetCourier.lastLat !== null &&
        targetCourier.lastLng !== null &&
        restaurant.pickupLat !== null &&
        restaurant.pickupLng !== null
          ? Math.round(distanceMeters([targetCourier.lastLat, targetCourier.lastLng], [restaurant.pickupLat, restaurant.pickupLng]))
          : null;
      await tx.courierOffer.create({
        data: {
          deliveryId: delivery.id,
          courierId: targetCourier.id,
          roundNo: 1,
          attemptNo: 1,
          status: 'PENDING',
          distanceM,
          offeredAt: now,
          expiresAt: new Date(now.getTime() + OFFER_TIMEOUT_MS),
        },
      });
      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          actorTelegramId: targetCourier.id,
          actorType: 'SYSTEM',
          action: 'COURIER_OFFERED',
          fromStatus: 'READY',
          toStatus: 'READY',
          details: { deliveryId: delivery.id, roundNo: 1, attemptNo: 1, distanceM, directTestOffer: true },
        },
      });
    }

    await tx.adminAuditEvent.create({
      data: {
        actorId: input.adminId,
        action: 'COURIER_TEST_ORDER_CREATED',
        targetType: 'Order',
        targetId: order.id,
        details: {
          orderCode: order.code,
          paymentMethod: input.paymentMethod,
          totalSom,
          deliveryFeeSom: feeSom,
          restaurantId: restaurant.id,
        },
      },
    });

    return { orderId: order.id, orderCode: order.code, deliveryId: delivery.id };
  });

  if (!targetCourier) {
    await runCourierDispatchCycle(now, { onlyOrderId: created.orderId });
  }

  const latest = await db.courierDelivery.findUniqueOrThrow({
    where: { id: created.deliveryId },
    select: {
      status: true,
      courier: { select: { name: true } },
      offers: {
        where: { status: 'PENDING' },
        orderBy: { offeredAt: 'desc' },
        take: 1,
        select: { courier: { select: { name: true } } },
      },
    },
  });

  return {
    ok: true,
    orderId: created.orderId,
    orderCode: created.orderCode,
    deliveryId: created.deliveryId,
    deliveryStatus: latest.status,
    paymentMethod: input.paymentMethod,
    totalSom,
    deliveryFeeSom: feeSom,
    dsShareSom: shareSom,
    restaurantName: restaurant.name,
    offeredToName: latest.courier?.name ?? latest.offers[0]?.courier.name ?? null,
  };
}
