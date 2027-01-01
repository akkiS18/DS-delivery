import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { dateKey, dayStart } from '../admin-payouts/service.js';
import { notifyAdmins } from '../admin-platform/service.js';
import { closeCancelledDeliveries } from './close-cancelled.js';
import { isPaymentCleared } from '../payment/status.js';
import { scheduleTaxiWhenPreparing } from '../taxi/service.js';
import {
  OFFER_TIMEOUT_MS,
  pickNearestCandidate,
  shouldEscalateSearch,
  type DispatchCandidate,
} from './dispatch-rules.js';
import { doorSom, dsPaysDriver } from './door-fare.js';
import type { LatLng } from './geo.js';
import { loadBalancesForCouriers, recordTaxiFallbackExpenseTx } from './ledger.js';
import { priceDelivery } from './quote.js';
import { COURIER_STALE_MS } from './runtime-rules.js';
import { isSameWay } from './same-way.js';
import { loadCourierSettings } from './settings.js';
import { switchOffIfMissedOffers } from './watchdog.js';

type Tx = Prisma.TransactionClient;

const TERMINAL_ORDER_STATUSES = [
  'CUSTOMER_CANCELLED',
  'RESTAURANT_REJECTED',
  'RESTAURANT_EXPIRED',
  'PAYMENT_EXPIRED',
  'CANCELLED',
  'FAILED',
  'COMPLETED',
];

/** K8: a blocked courier (strikes, lost order) is never offered an order. */
const notBlocked = (now: Date) => ({ OR: [{ blockedUntil: null }, { blockedUntil: { lte: now } }] });

/** True when at least one active, unblocked courier has "Ishdaman" on and pinged within 2 minutes. */
export async function hasOnlineCourier(tx: Tx | typeof db = db, now = new Date()): Promise<boolean> {
  const cutoff = new Date(now.getTime() - COURIER_STALE_MS);
  const count = await tx.courier.count({
    where: { isActive: true, isOnline: true, lastLocationAt: { gte: cutoff }, ...notBlocked(now) },
  });
  return count > 0;
}

/**
 * Standard rule (docs/PLAN_COURIER_APP.md): when courier mode is ON and taxi backup is OFF,
 * delivery checkout closes with HOZIR_KURYER_YOQ if no courier is online; PICKUP and WALK_OK stay open.
 */
export async function checkCourierCheckoutAvailability(
  tx: Tx | typeof db,
  input: { deliveryPreference: string; now?: Date },
): Promise<{ ok: true } | { ok: false; reason: 'HOZIR_KURYER_YOQ' }> {
  const settings = await loadCourierSettings(tx);
  if (!settings.modeEnabled) return { ok: true };
  if (input.deliveryPreference === 'PICKUP' || input.deliveryPreference === 'WALK_OK') return { ok: true };
  if (settings.taxiBackup) return { ok: true };
  return (await hasOnlineCourier(tx, input.now ?? new Date()))
    ? { ok: true }
    : { ok: false, reason: 'HOZIR_KURYER_YOQ' };
}

export interface ScheduleCourierOrderInput {
  id: string;
  restaurantId: string;
  createdViaBot: boolean;
  deliveryPreference: string;
  deliveryMode: string;
  totalSom: number;
  courierFeeSom: number | null;
  courierDsShareSom: number | null;
  /** The price of the way the customer pays at the door (door-fare.ts); null = none. */
  taxiFareSom: number | null;
  /** The part of it already paid by card. */
  fareOnCardSom: number | null;
  deliveryLat: number | null;
  deliveryLng: number | null;
  payment: { method: string } | null;
}

/**
 * Called from restaurant workflow (START_PREPARING and MARK_READY).
 * Returns `handled: true` when the order belongs to DS Kuryer (even if waiting until READY due to `offerAt: 'READY'`),
 * so the caller skips taxi scheduling.
 */
export async function scheduleCourierForOrder(
  tx: Tx,
  order: ScheduleCourierOrderInput,
  trigger: 'PREPARING' | 'READY',
  now: Date,
  opts: { walkDeclined?: boolean } = {},
): Promise<{ handled: boolean; created: boolean }> {
  if (!order.createdViaBot) return { handled: false, created: false };
  if (order.deliveryPreference === 'PICKUP' || order.deliveryMode === 'SELF' || order.deliveryMode === 'PICKUP') {
    return { handled: false, created: false };
  }

  const settings = await loadCourierSettings(tx);

  if (order.deliveryMode === 'COURIER') {
    if (trigger === 'PREPARING' && settings.offerAt !== 'ACCEPTED') {
      return { handled: true, created: false };
    }
    const existing = await tx.courierDelivery.count({ where: { orderId: order.id } });
    if (existing > 0) return { handled: true, created: false };
    const isCash = order.payment?.method === 'CASH';
    const feeSom = order.courierFeeSom ?? 0;
    const dsShareSom = order.courierDsShareSom ?? 0;
    await tx.courierDelivery.create({
      data: {
        orderId: order.id,
        status: 'SEARCHING',
        deliveryFeeSom: feeSom,
        dsShareSom,
        foodCashSom: isCash ? order.totalSom : 0,
        feeCashSom: isCash || order.taxiFareSom !== null ? doorSom(order, feeSom) : 0,
        searchStartedAt: now,
      },
    });
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        actorTelegramId: 'SYSTEM',
        actorType: 'SYSTEM',
        action: 'COURIER_SEARCH_STARTED',
        fromStatus: trigger,
        toStatus: trigger,
        details: { trigger, deliveryFeeSom: feeSom },
      },
    });
    return { handled: true, created: true };
  }

  // WALK_OK order declined by restaurant at "Tayyor": call DS courier if courier mode is ON and zone quote succeeds.
  if (opts.walkDeclined && settings.modeEnabled && order.deliveryLat !== null && order.deliveryLng !== null) {
    const rest = await tx.restaurant.findUnique({ where: { id: order.restaurantId }, select: { pickupLat: true, pickupLng: true } });
    const quote = await priceDelivery(tx, {
      restaurant: rest ?? { pickupLat: null, pickupLng: null },
      customer: [order.deliveryLat, order.deliveryLng],
      sharePercent: settings.sharePercent,
    });
    if (quote.ok) {
      // The customer was told a price at checkout: it stays, whatever the tariff or the surcharge says by now.
      const priceSom = order.taxiFareSom ?? quote.priceSom, shareSom = Math.min(quote.dsShareSom, priceSom);
      await tx.order.update({
        where: { id: order.id },
        data: {
          deliveryMode: 'COURIER',
          courierFeeSom: priceSom,
          courierDsShareSom: shareSom,
          ...(quote.atDoor ? { taxiFareSom: priceSom } : {}),
          courierFromZoneId: quote.fromZoneId,
          courierToZoneId: quote.toZoneId,
        },
      });
      const isCash = order.payment?.method === 'CASH';
      await tx.courierDelivery.create({
        data: {
          orderId: order.id,
          status: 'SEARCHING',
          deliveryFeeSom: priceSom,
          dsShareSom: shareSom,
          foodCashSom: isCash ? order.totalSom : 0,
          // Walking delivery had no online delivery payment: customer pays delivery fee in cash at the door.
          feeCashSom: priceSom,
          searchStartedAt: now,
        },
      });
      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          actorTelegramId: 'SYSTEM',
          actorType: 'SYSTEM',
          action: 'COURIER_SEARCH_STARTED',
          fromStatus: 'READY',
          toStatus: 'READY',
          details: { trigger: 'WALK_DECLINED', deliveryFeeSom: priceSom },
        },
      });
      return { handled: true, created: true };
    }
  }

  return { handled: false, created: false };
}

export interface CourierDispatchCycleStats {
  expiredOffers: number;
  offered: number;
  reofferedRounds: number;
  fallbacksToTaxi: number;
  adminAlerts: number;
  adminEscalations: number;
}

/**
 * Runs one DB-backed courier dispatch cycle:
 *  0. Closes deliveries whose order was cancelled (close-cancelled.ts).
 *  1. Expires PENDING offers past their 40-second deadline and puts their delivery back to SEARCHING.
 *  2. For each SEARCHING delivery, offers to the nearest eligible online courier, or — if none left —
 *     either falls back to taxi (when taxiBackup is ON) or increments roundNo to re-offer and alerts admins.
 */
export async function runCourierDispatchCycle(
  now = new Date(),
  opts: { onlyOrderId?: string } = {},
): Promise<CourierDispatchCycleStats> {
  const stats: CourierDispatchCycleStats = {
    expiredOffers: 0,
    offered: 0,
    reofferedRounds: 0,
    fallbacksToTaxi: 0,
    adminAlerts: 0,
    adminEscalations: 0,
  };
  // 0. Cancelled orders leave the courier first: he may be offered another one in this same cycle.
  const alerts = await closeCancelledDeliveries(now, opts.onlyOrderId);

  // 1. Expire timed-out offers.
  const expired = await db.courierOffer.findMany({
    where: {
      status: 'PENDING',
      expiresAt: { lte: now },
      ...(opts.onlyOrderId ? { delivery: { orderId: opts.onlyOrderId } } : {}),
    },
    select: { id: true, deliveryId: true, courierId: true, attemptNo: true, roundNo: true },
    take: 50,
  });

  for (const off of expired) {
    const didExpire = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "CourierDelivery" WHERE "id" = ${off.deliveryId} FOR UPDATE`;
      const res = await tx.courierOffer.updateMany({
        where: { id: off.id, status: 'PENDING' },
        data: { status: 'EXPIRED', respondedAt: now },
      });
      if (res.count !== 1) return false;
      const delivery = await tx.courierDelivery.findUnique({
        where: { id: off.deliveryId },
        select: { id: true, status: true, orderId: true, order: { select: { status: true } } },
      });
      if (delivery && delivery.status === 'OFFERED') {
        await tx.courierDelivery.update({ where: { id: delivery.id }, data: { status: 'SEARCHING', courierId: null } });
        await tx.orderEvent.create({
          data: {
            orderId: delivery.orderId,
            actorTelegramId: off.courierId,
            actorType: 'SYSTEM',
            action: 'COURIER_OFFER_EXPIRED',
            fromStatus: delivery.order.status,
            toStatus: delivery.order.status,
            details: { deliveryId: delivery.id, offerId: off.id, roundNo: off.roundNo, attemptNo: off.attemptNo },
          },
        });
      }
      return true;
    });
    if (didExpire) {
      stats.expiredOffers++;
      // K8: 3 offers in a row left unanswered -> the courier is switched off duty (the app shows why).
      await switchOffIfMissedOffers(off.courierId, now).catch(() => false);
    }
  }

  // 2. Process SEARCHING deliveries.
  const settings = await loadCourierSettings();
  const searching = await db.courierDelivery.findMany({
    where: {
      status: 'SEARCHING',
      ...(opts.onlyOrderId ? { orderId: opts.onlyOrderId } : {}),
    },
    orderBy: [{ searchStartedAt: 'asc' }, { id: 'asc' }],
    take: 20,
    select: { id: true, orderId: true },
  });

  const today = dayStart(dateKey(now));
  const cutoff = new Date(now.getTime() - COURIER_STALE_MS);

  for (const row of searching) {
    const outcome = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${row.orderId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "CourierDelivery" WHERE "id" = ${row.id} FOR UPDATE`;

      const delivery = await tx.courierDelivery.findUnique({
        where: { id: row.id },
        include: {
          order: {
            select: {
              id: true,
              code: true,
              status: true,
              restaurantId: true,
              customerId: true,
              addressText: true,
              deliveryLat: true,
              deliveryLng: true,
              taxiCompanyId: true,
              createdViaBot: true,
              paymentIsTest: true,
              taxiFareSom: true,
              fareOnCardSom: true,
              payment: { select: { method: true, status: true } },
              restaurant: { select: { name: true, pickupLat: true, pickupLng: true } },
            },
          },
        },
      });
      if (!delivery || delivery.status !== 'SEARCHING') return { kind: 'SKIP' as const };
      const ord = delivery.order;
      if (TERMINAL_ORDER_STATUSES.includes(ord.status)) {
        await tx.courierDelivery.update({ where: { id: delivery.id }, data: { status: 'CANCELLED', courierId: null } });
        return { kind: 'SKIP' as const };
      }
      if (!ord.createdViaBot || !['PREPARING', 'READY'].includes(ord.status) || !isPaymentCleared(ord.payment?.status)) {
        return { kind: 'SKIP' as const };
      }

      const [onlineCouriers, pastOffersInRound, maxAttemptAgg] = await Promise.all([
        tx.courier.findMany({
          where: { isActive: true, isOnline: true, lastLocationAt: { gte: cutoff }, ...notBlocked(now) },
          select: { id: true, isActive: true, isOnline: true, lastLat: true, lastLng: true, lastLocationAt: true, cashLimitSom: true },
        }),
        tx.courierOffer.findMany({
          where: { deliveryId: delivery.id, roundNo: delivery.roundNo },
          select: { courierId: true },
        }),
        tx.courierOffer.aggregate({
          where: { deliveryId: delivery.id },
          _max: { attemptNo: true },
        }),
      ]);

      const courierIds = onlineCouriers.map(c => c.id);
      const [activeDeliveries, pendingOffers, balances] = courierIds.length
        ? await Promise.all([
            tx.courierDelivery.findMany({
              where: { courierId: { in: courierIds }, status: { in: ['ASSIGNED', 'PICKED_UP'] } },
              select: { courierId: true, status: true, order: { select: { restaurantId: true, customerId: true, addressText: true, deliveryLat: true, deliveryLng: true } } },
            }),
            tx.courierOffer.findMany({
              where: { courierId: { in: courierIds }, status: 'PENDING', expiresAt: { gt: now }, delivery: { status: 'OFFERED' } },
              select: { courierId: true },
            }),
            loadBalancesForCouriers(
              tx,
              onlineCouriers.map(c => ({ id: c.id, cashLimitSom: c.cashLimitSom ?? settings.defaultCashLimitSom })),
              now,
            ),
          ])
        : [[], [], new Map()];

      const pendingSet = new Set(pendingOffers.map(p => p.courierId));
      const summaries = await Promise.all(activeDeliveries.map(async a => ({
        courierId: a.courierId,
        restaurantId: a.order.restaurantId,
        status: a.status,
        sameWay: a.order.restaurantId === ord.restaurantId && await isSameWay(ord.restaurant, a.order, ord),
      })));
      const candidates: DispatchCandidate[] = onlineCouriers.map(c => {
        const active = summaries.filter(a => a.courierId === c.id);
        const bal = balances.get(c.id);
        return {
          id: c.id,
          isActive: c.isActive,
          isOnline: c.isOnline,
          lastLat: c.lastLat,
          lastLng: c.lastLng,
          lastLocationAt: c.lastLocationAt,
          hasPendingOffer: pendingSet.has(c.id),
          activeDeliveries: active,
          cashBlocked: bal?.cashBlocked ?? false,
        };
      });

      const restPoint: LatLng | null =
        ord.restaurant.pickupLat !== null && ord.restaurant.pickupLng !== null
          ? [ord.restaurant.pickupLat, ord.restaurant.pickupLng]
          : null;
      const isCashOrder = delivery.foodCashSom > 0 || delivery.feeCashSom > 0 || ord.payment?.method === 'CASH';
      const triedInRound = new Set(pastOffersInRound.map(o => o.courierId));

      const picked = pickNearestCandidate({
        restaurantPoint: restPoint,
        restaurantId: ord.restaurantId,
        isCashOrder,
        candidates,
        triedInRound,
        now,
      });

      if (picked) {
        const attemptNo = (maxAttemptAgg._max.attemptNo ?? 0) + 1;
        await tx.courierOffer.create({
          data: {
            deliveryId: delivery.id,
            courierId: picked.courierId,
            roundNo: delivery.roundNo,
            attemptNo,
            status: 'PENDING',
            distanceM: picked.distanceM,
            offeredAt: now,
            expiresAt: new Date(now.getTime() + OFFER_TIMEOUT_MS),
          },
        });
        await tx.courierDelivery.update({ where: { id: delivery.id }, data: { status: 'OFFERED', courierId: null } });
        await tx.orderEvent.create({
          data: {
            orderId: ord.id,
            actorTelegramId: picked.courierId,
            actorType: 'SYSTEM',
            action: 'COURIER_OFFERED',
            fromStatus: ord.status,
            toStatus: ord.status,
            details: { deliveryId: delivery.id, roundNo: delivery.roundNo, attemptNo, distanceM: picked.distanceM },
          },
        });
        return { kind: 'OFFERED' as const };
      }

      // No eligible untried courier left in this round.
      if (settings.taxiBackup && !ord.paymentIsTest) {
        const dsPaysTaxi = dsPaysDriver(ord, true);
        await tx.courierDelivery.update({ where: { id: delivery.id }, data: { status: 'FALLBACK_TAXI', courierId: null } });
        if (dsPaysTaxi) {
          await recordTaxiFallbackExpenseTx(tx, {
            deliveryId: delivery.id,
            orderId: ord.id,
            customerPaidFeeSom: ord.fareOnCardSom ?? delivery.deliveryFeeSom,
          });
        }
        await tx.order.update({ where: { id: ord.id }, data: { deliveryMode: 'TAXI' } });
        await tx.orderEvent.create({
          data: {
            orderId: ord.id,
            actorTelegramId: 'SYSTEM',
            actorType: 'SYSTEM',
            action: 'COURIER_FALLBACK_TO_TAXI',
            fromStatus: ord.status,
            toStatus: ord.status,
            details: { deliveryId: delivery.id, roundNo: delivery.roundNo, dsPaysTaxi },
          },
        });
        await scheduleTaxiWhenPreparing(
          tx,
          { id: ord.id, taxiCompanyId: ord.taxiCompanyId, createdViaBot: ord.createdViaBot, deliveryPreference: 'TAXI' },
          0,
          now,
          { immediate: true },
        );
        return {
          kind: 'FALLBACK_TAXI' as const,
          alert: `🚕 Kuryer topilmadi #${ord.code} (${ord.restaurant.name}): „Taksi zaxira“ orqali taksiga o‘tkazildi${dsPaysTaxi ? ' (yo‘l haqini DS to‘laydi)' : ''}.`,
        };
      }

      const reoffer = triedInRound.size > 0;
      const firstAlert = delivery.adminAlertedAt === null;
      const escalate = shouldEscalateSearch({ searchStartedAt: delivery.searchStartedAt, adminEscalatedAt: delivery.adminEscalatedAt, now });

      if (reoffer || firstAlert || escalate) {
        await tx.courierDelivery.update({
          where: { id: delivery.id },
          data: {
            ...(reoffer ? { roundNo: delivery.roundNo + 1 } : {}),
            ...(firstAlert ? { adminAlertedAt: now } : {}),
            ...(escalate ? { adminEscalatedAt: now } : {}),
          },
        });
      }

      return {
        kind: 'REOFFER' as const,
        reoffer,
        firstAlert,
        escalate,
        code: ord.code,
        restaurantName: ord.restaurant.name,
      };
    });

    if (outcome.kind === 'OFFERED') {
      stats.offered++;
    } else if (outcome.kind === 'FALLBACK_TAXI') {
      stats.fallbacksToTaxi++;
      alerts.push(outcome.alert);
    } else if (outcome.kind === 'REOFFER') {
      if (outcome.reoffer) stats.reofferedRounds++;
      if (outcome.firstAlert) {
        stats.adminAlerts++;
        alerts.push(`⚠️ Kuryer topilmadi #${outcome.code} (${outcome.restaurantName}): barcha kuryerlar javob bermadi, qayta taklif boshlandi. DS Admin ilovasida qo‘lda biriktirishingiz mumkin.`);
      }
      if (outcome.escalate) {
        stats.adminEscalations++;
        alerts.push(`🚨 10 daqiqadan beri kuryer topilmayapti #${outcome.code} (${outcome.restaurantName}). DS Admin ilovasida kuryer biriktiring yoki buyurtmani bekor qiling.`);
      }
    }
  }

  if (alerts.length) {
    await Promise.all(alerts.map(text => notifyAdmins(text).catch(() => undefined)));
  }

  return stats;
}
