import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { dateKey, dayStart } from '../admin-payouts/service.js';
import { isSupportAdmin } from '../support/service.js';
import { loadCourierSettings } from './settings.js';
import { isProdRealMode } from './test-order.js';
import {
  accountBalanceSom,
  accountLine,
  deliveryLedgerDeltas,
  planAccountMove,
  planCashHandover,
  planCourierPayout,
  summarizeCourierLedger,
  type AccountMove,
  type LedgerSums,
} from './ledger-rules.js';
import type { CourierBalanceSummary } from './runtime-rules.js';

type Tx = Prisma.TransactionClient | typeof db;
const NOTE_MAX = 300;
const EMPTY_SUMS: LedgerSums = { cardEarningDeltaSom: 0, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 0 };

function assertAdmin(adminId: string): void {
  if (!isSupportAdmin(adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
}

function cleanNote(note?: string | null): string | null {
  const t = (note ?? '').trim();
  if (t.length > NOTE_MAX) throw new Error('ADMIN_IZOH_NOTOGRI');
  return t || null;
}

/**
 * Appends the immutable courier ledger entry for one DELIVERED or NO_SHOW delivery.
 * Idempotent per deliveryId (checked under the Order row lock).
 */
export async function recordDeliveryLedgerTx(
  tx: Prisma.TransactionClient,
  input: {
    courierId: string;
    deliveryId: string;
    orderId: string;
    status: 'DELIVERED' | 'NO_SHOW';
    deliveryFeeSom: number;
    dsShareSom: number;
    foodCashSom: number;
    feeCashSom: number;
    actorId: string;
  },
): Promise<{ recorded: boolean }> {
  const existing = await tx.courierLedgerEntry.findFirst({
    where: { deliveryId: input.deliveryId },
    select: { id: true },
  });
  if (existing) return { recorded: false };

  const deltas = deliveryLedgerDeltas(input);
  await tx.courierLedgerEntry.create({
    data: {
      courierId: input.courierId,
      deliveryId: input.deliveryId,
      orderId: input.orderId,
      kind: deltas.kind,
      cardEarningDeltaSom: deltas.cardEarningDeltaSom,
      cashFoodDeltaSom: deltas.cashFoodDeltaSom,
      dsShareDebtDeltaSom: deltas.dsShareDebtDeltaSom,
      actorId: input.actorId,
    },
  });
  return { recorded: true };
}

export async function loadBalancesForCouriers(
  tx: Tx,
  couriers: ReadonlyArray<{ id: string; cashLimitSom: number }>,
  now = new Date(),
): Promise<Map<string, CourierBalanceSummary>> {
  const out = new Map<string, CourierBalanceSummary>();
  if (couriers.length === 0) return out;
  const ids = couriers.map(c => c.id);
  const today = dayStart(dateKey(now));

  const [ledgerGroups, todayDeliveries] = await Promise.all([
    tx.courierLedgerEntry.groupBy({
      by: ['courierId'],
      where: { courierId: { in: ids } },
      _sum: { cardEarningDeltaSom: true, cashFoodDeltaSom: true, dsShareDebtDeltaSom: true },
    }),
    tx.courierDelivery.findMany({
      where: {
        courierId: { in: ids },
        status: { in: ['DELIVERED', 'NO_SHOW'] },
        OR: [{ deliveredAt: { gte: today } }, { noShowAt: { gte: today } }],
        ...(isProdRealMode() ? { order: { paymentIsTest: false } } : {}),
      },
      select: { courierId: true, deliveryFeeSom: true, dsShareSom: true },
    }),
  ]);

  const sumsByCourier = new Map<string, LedgerSums>();
  for (const g of ledgerGroups) {
    sumsByCourier.set(g.courierId, {
      cardEarningDeltaSom: g._sum.cardEarningDeltaSom ?? 0,
      cashFoodDeltaSom: g._sum.cashFoodDeltaSom ?? 0,
      dsShareDebtDeltaSom: g._sum.dsShareDebtDeltaSom ?? 0,
    });
  }
  const earnedTodayByCourier = new Map<string, number>();
  for (const d of todayDeliveries) {
    if (!d.courierId) continue;
    const net = Math.max(0, d.deliveryFeeSom - d.dsShareSom);
    earnedTodayByCourier.set(d.courierId, (earnedTodayByCourier.get(d.courierId) ?? 0) + net);
  }

  for (const c of couriers) {
    out.set(
      c.id,
      summarizeCourierLedger({
        sums: sumsByCourier.get(c.id) ?? EMPTY_SUMS,
        earnedTodaySom: earnedTodayByCourier.get(c.id) ?? 0,
        cashLimitSom: c.cashLimitSom,
      }),
    );
  }
  return out;
}

export async function loadCourierBalanceFromLedger(
  tx: Tx,
  courierId: string,
  cashLimitSom: number,
  now = new Date(),
): Promise<CourierBalanceSummary> {
  const map = await loadBalancesForCouriers(tx, [{ id: courierId, cashLimitSom }], now);
  return map.get(courierId)!;
}

const taxiFallbackSelect = {
  id: true, deliveryId: true, orderId: true, customerPaidFeeSom: true, actualTaxiSom: true, dsLossSom: true, paidAt: true, note: true, createdAt: true,
  order: { select: { code: true, restaurant: { select: { name: true } } } },
} satisfies Prisma.CourierTaxiFallbackSelect;

export async function courierMoneyOverview(adminId: string, now = new Date()) {
  assertAdmin(adminId);
  const [settings, couriers, taxiFallbacks] = await Promise.all([
    loadCourierSettings(),
    db.courier.findMany({
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true, phone: true, isActive: true, cashLimitSom: true },
    }),
    // What is still to be paid to a taxi must never fall off the end of the list.
    Promise.all([
      db.courierTaxiFallback.findMany({ where: { paidAt: null }, orderBy: { createdAt: 'desc' }, take: 300, select: taxiFallbackSelect }),
      db.courierTaxiFallback.findMany({ where: { paidAt: { not: null } }, orderBy: { createdAt: 'desc' }, take: 30, select: taxiFallbackSelect }),
    ]).then(([open, paid]) => [...open, ...paid]),
  ]);

  const balances = await loadBalancesForCouriers(
    db,
    couriers.map(c => ({ id: c.id, cashLimitSom: c.cashLimitSom ?? settings.defaultCashLimitSom })),
    now,
  );

  const rows = couriers
    .map(c => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      isActive: c.isActive,
      balance: balances.get(c.id)!,
    }))
    .filter(
      r => r.isActive || r.balance.cashHeldTotalSom > 0 || r.balance.cardEarningDueSom > 0 || r.balance.earnedTodaySom > 0,
    );

  const fallbacks = taxiFallbacks.map(f => ({
    id: f.id,
    deliveryId: f.deliveryId ?? '', // the installed admin app expects a text
    orderCode: f.order.code,
    restaurantName: f.order.restaurant.name,
    customerPaidFeeSom: f.customerPaidFeeSom,
    actualTaxiSom: f.actualTaxiSom,
    dsLossSom: f.dsLossSom,
    paidAt: f.paidAt?.toISOString() ?? null,
    note: f.note,
    createdAt: f.createdAt.toISOString(),
  }));

  const totals = {
    cashFoodHeldSom: rows.reduce((s, r) => s + r.balance.cashFoodHeldSom, 0),
    dsShareDebtSom: rows.reduce((s, r) => s + r.balance.dsShareDebtSom, 0),
    cashHeldTotalSom: rows.reduce((s, r) => s + r.balance.cashHeldTotalSom, 0),
    netPayoutDueSom: rows.reduce((s, r) => s + r.balance.netPayoutDueSom, 0),
    taxiFallbackUnsettledCount: fallbacks.filter(f => f.paidAt === null).length,
    taxiFallbackTotalLossSom: fallbacks.reduce((s, f) => s + (f.dsLossSom ?? 0), 0),
  };

  return {
    couriers: rows,
    totals,
    taxiFallbacks: fallbacks,
    generatedAt: now.toISOString(),
  };
}

/**
 * Admin records "Naqd qabul qildim": the courier handed over physical cash in person.
 * Clears held food money first, then DS share debt.
 */
export async function recordCashHandover(input: {
  adminId: string;
  courierId: string;
  amountSom: number;
  note?: string | null;
  now?: Date;
}) {
  assertAdmin(input.adminId);
  const note = cleanNote(input.note);
  const now = input.now ?? new Date();

  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7042, hashtext(${input.courierId}))`;
    const courier = await tx.courier.findUnique({
      where: { id: input.courierId },
      select: { id: true, name: true, cashLimitSom: true },
    });
    if (!courier) throw new Error('KURYER_TOPILMADI');
    const settings = await loadCourierSettings(tx);
    const limit = courier.cashLimitSom ?? settings.defaultCashLimitSom;
    const before = await loadCourierBalanceFromLedger(tx, courier.id, limit, now);
    const plan = planCashHandover({
      cashFoodHeldSom: before.cashFoodHeldSom,
      dsShareDebtSom: before.dsShareDebtSom,
      amountSom: input.amountSom,
    });

    await tx.courierLedgerEntry.create({
      data: {
        courierId: courier.id,
        kind: 'CASH_HANDOVER',
        cardEarningDeltaSom: 0,
        cashFoodDeltaSom: plan.cashFoodDeltaSom,
        dsShareDebtDeltaSom: plan.dsShareDebtDeltaSom,
        actorId: input.adminId,
        note,
        createdAt: now,
      },
    });
    await tx.adminAuditEvent.create({
      data: {
        actorId: input.adminId,
        action: 'COURIER_CASH_HANDOVER',
        targetType: 'Courier',
        targetId: courier.id,
        details: {
          amountSom: input.amountSom,
          foodPaidSom: plan.foodPaidSom,
          sharePaidSom: plan.sharePaidSom,
          note,
        },
      },
    });
    const balanceAfter = await loadCourierBalanceFromLedger(tx, courier.id, limit, now);
    return {
      ok: true as const,
      courierId: courier.id,
      courierName: courier.name,
      amountSom: input.amountSom,
      foodPaidSom: plan.foodPaidSom,
      sharePaidSom: plan.sharePaidSom,
      balanceAfter,
    };
  });
}

/**
 * Admin marks end-of-day payout "To'landi" after transferring net earnings (`cardEarningDue - dsShareDebt`) to courier's bank card.
 * Expected amount must match live ledger (`expectedSom`); stale screens receive CHANGED with updated `payoutSom`.
 */
export async function recordCourierPayout(input: {
  adminId: string;
  courierId: string;
  expectedSom: number;
  note?: string | null;
  now?: Date;
}) {
  assertAdmin(input.adminId);
  const note = cleanNote(input.note);
  const now = input.now ?? new Date();

  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7042, hashtext(${input.courierId}))`;
    const courier = await tx.courier.findUnique({
      where: { id: input.courierId },
      select: { id: true, name: true, cashLimitSom: true },
    });
    if (!courier) throw new Error('KURYER_TOPILMADI');
    const settings = await loadCourierSettings(tx);
    const limit = courier.cashLimitSom ?? settings.defaultCashLimitSom;
    const before = await loadCourierBalanceFromLedger(tx, courier.id, limit, now);
    const plan = planCourierPayout({
      cardEarningDueSom: before.cardEarningDueSom,
      dsShareDebtSom: before.dsShareDebtSom,
      expectedSom: input.expectedSom,
    });
    if (!plan.ok) {
      if (plan.reason === 'NOTHING_DUE') throw new Error('TOLOV_YOQ');
      throw Object.assign(new Error('SUMMA_OZGARDI'), { payoutSom: plan.payoutSom });
    }

    await tx.courierLedgerEntry.create({
      data: {
        courierId: courier.id,
        kind: 'PAYOUT',
        cardEarningDeltaSom: plan.cardEarningDeltaSom,
        cashFoodDeltaSom: 0,
        dsShareDebtDeltaSom: plan.dsShareDebtDeltaSom,
        actorId: input.adminId,
        note,
        createdAt: now,
      },
    });
    await tx.adminAuditEvent.create({
      data: {
        actorId: input.adminId,
        action: 'COURIER_PAYOUT',
        targetType: 'Courier',
        targetId: courier.id,
        details: {
          payoutSom: plan.payoutSom,
          shareOffsetSom: plan.shareOffsetSom,
          note,
        },
      },
    });
    const balanceAfter = await loadCourierBalanceFromLedger(tx, courier.id, limit, now);
    return {
      ok: true as const,
      courierId: courier.id,
      courierName: courier.name,
      payoutSom: plan.payoutSom,
      shareOffsetSom: plan.shareOffsetSom,
      balanceAfter,
    };
  });
}

/**
 * The admin tops up the courier's account ("20 000 so'm tashladi") or sends him money from it. Any sum, not only the whole balance.
 * `requestId` (made by the admin app once per dialog) becomes the ledger row's primary key: a second tap or a retry after a lost answer finds the
 * first row and moves nothing. A withdrawal never takes more than there is; the balance is read under the courier's lock.
 */
export async function moveCourierAccount(input: {
  adminId: string;
  courierId: string;
  move: AccountMove;
  amountSom: number;
  requestId: string;
  note?: string | null;
  now?: Date;
}) {
  assertAdmin(input.adminId);
  const note = cleanNote(input.note);
  const now = input.now ?? new Date();
  if (!/^[0-9a-fA-F-]{36}$/.test(input.requestId)) throw new Error('SOROV_NOTOGRI');
  const entryId = `req_${input.requestId.toLowerCase()}`;

  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7042, hashtext(${input.courierId}))`;
    const courier = await tx.courier.findUnique({ where: { id: input.courierId }, select: { id: true, name: true, cashLimitSom: true } });
    if (!courier) throw new Error('KURYER_TOPILMADI');
    const settings = await loadCourierSettings(tx);
    const limit = courier.cashLimitSom ?? settings.defaultCashLimitSom;
    const done = { ok: true as const, courierId: courier.id, courierName: courier.name, move: input.move, amountSom: input.amountSom };

    const kind = input.move === 'TOPUP' ? 'CASH_HANDOVER' : 'PAYOUT';
    const first = await tx.courierLedgerEntry.findUnique({ where: { id: entryId }, select: { courierId: true, kind: true, cardEarningDeltaSom: true } });
    if (first) {
      if (first.courierId !== courier.id || first.kind !== kind || Math.abs(first.cardEarningDeltaSom) !== input.amountSom) throw new Error('SOROV_BAND');
      return { ...done, changed: false, balanceAfter: await loadCourierBalanceFromLedger(tx, courier.id, limit, now) };
    }

    const before = await loadCourierBalanceFromLedger(tx, courier.id, limit, now);
    const plan = planAccountMove({ move: input.move, amountSom: input.amountSom, balanceSom: before.balanceSom });
    await tx.courierLedgerEntry.create({ data: { id: entryId, courierId: courier.id, ...plan, actorId: input.adminId, note, createdAt: now } });
    await tx.adminAuditEvent.create({
      data: {
        actorId: input.adminId,
        action: input.move === 'TOPUP' ? 'COURIER_ACCOUNT_TOPUP' : 'COURIER_ACCOUNT_WITHDRAW',
        targetType: 'Courier',
        targetId: courier.id,
        details: { amountSom: input.amountSom, balanceBeforeSom: before.balanceSom, entryId, note },
      },
    });
    return { ...done, changed: true, balanceAfter: await loadCourierBalanceFromLedger(tx, courier.id, limit, now) };
  });
}

const ACCOUNT_LINES = 50;

/** The account and its last movements, newest first. The caller has already checked who asks (the courier himself or an administrator). */
export async function courierAccount(courierId: string) {
  const [sums, entries] = await Promise.all([
    db.courierLedgerEntry.aggregate({ where: { courierId }, _sum: { cardEarningDeltaSom: true, cashFoodDeltaSom: true, dsShareDebtDeltaSom: true } }),
    db.courierLedgerEntry.findMany({
      where: { courierId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: ACCOUNT_LINES,
      select: {
        id: true, kind: true, cardEarningDeltaSom: true, cashFoodDeltaSom: true, dsShareDebtDeltaSom: true, createdAt: true,
        delivery: { select: { dsShareSom: true } }, order: { select: { code: true, restaurant: { select: { name: true } } } },
      },
    }),
  ]);
  return {
    balanceSom: accountBalanceSom({
      cardEarningDeltaSom: sums._sum.cardEarningDeltaSom ?? 0, cashFoodDeltaSom: sums._sum.cashFoodDeltaSom ?? 0, dsShareDebtDeltaSom: sums._sum.dsShareDebtDeltaSom ?? 0,
    }),
    entries: entries.map(e => ({ id: e.id, at: e.createdAt.toISOString(), orderCode: e.order?.code ?? null, restaurantName: e.order?.restaurant.name ?? null, ...accountLine({ ...e, dsShareSom: e.delivery?.dsShareSom ?? null }) })),
  };
}

export async function adminCourierAccount(adminId: string, courierId: string) {
  assertAdmin(adminId);
  const courier = await db.courier.findUnique({ where: { id: courierId }, select: { id: true, name: true } });
  if (!courier) throw new Error('KURYER_TOPILMADI');
  return { courierId: courier.id, courierName: courier.name, ...(await courierAccount(courier.id)) };
}

export async function recordTaxiFallbackExpenseTx(
  tx: Prisma.TransactionClient,
  input: { deliveryId: string; orderId: string; customerPaidFeeSom: number },
): Promise<void> {
  const existing = await tx.courierTaxiFallback.findFirst({ where: { OR: [{ deliveryId: input.deliveryId }, { orderId: input.orderId }] }, select: { id: true } });
  if (existing) return;
  await tx.courierTaxiFallback.create({
    data: {
      deliveryId: input.deliveryId,
      orderId: input.orderId,
      customerPaidFeeSom: Math.max(0, input.customerPaidFeeSom),
    },
  });
}

export async function settleTaxiFallbackExpense(input: {
  adminId: string;
  id: string;
  actualTaxiSom: number;
  note?: string | null;
  now?: Date;
}) {
  assertAdmin(input.adminId);
  if (!Number.isInteger(input.actualTaxiSom) || input.actualTaxiSom < 0 || input.actualTaxiSom > 1_000_000) {
    throw new Error('SUMMA_NOTOGRI');
  }
  const note = cleanNote(input.note);
  const now = input.now ?? new Date();

  return db.$transaction(async tx => {
    const row = await tx.courierTaxiFallback.findUnique({ where: { id: input.id } });
    if (!row) throw new Error('TAKSI_XARAJAT_TOPILMADI');
    const dsLossSom = input.actualTaxiSom - row.customerPaidFeeSom;
    const updated = await tx.courierTaxiFallback.update({
      where: { id: row.id },
      data: {
        actualTaxiSom: input.actualTaxiSom,
        dsLossSom,
        paidBy: input.adminId,
        paidAt: now,
        note,
      },
      select: {
        id: true,
        customerPaidFeeSom: true,
        actualTaxiSom: true,
        dsLossSom: true,
        paidAt: true,
        note: true,
      },
    });
    await tx.adminAuditEvent.create({
      data: {
        actorId: input.adminId,
        action: 'COURIER_TAXI_FALLBACK_SETTLED',
        targetType: 'CourierTaxiFallback',
        targetId: row.id,
        details: {
          orderId: row.orderId,
          customerPaidFeeSom: row.customerPaidFeeSom,
          actualTaxiSom: input.actualTaxiSom,
          dsLossSom,
          note,
        },
      },
    });
    return { ok: true as const, ...updated, paidAt: updated.paidAt!.toISOString() };
  });
}

/**
 * Decision 27: when enabling DS Kuryer mode, all active restaurants move to platform cards (`collectsToPlatform = true`,
 * `manualPaymentCheck = false`) so delivery fees paid by card land on DS's pool cards. Restaurants with open QUEUED/AWAITING
 * real card payments are skipped cleanly and listed in `skipped` so matched bank mails are never stranded.
 */
export async function switchAllRestaurantsToPlatformCards(input: { adminId: string }) {
  assertAdmin(input.adminId);
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7013, 3001)`;
    const poolCards = await tx.card.count({
      where: { restaurantId: null, isTest: false, active: true, approvalStatus: 'APPROVED' },
    });
    if (poolCards === 0) throw new Error('PLATFORMA_KARTASI_YOQ');

    const restaurants = await tx.restaurant.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, slug: true, name: true, collectsToPlatform: true, manualPaymentCheck: true },
    });

    let alreadyOn = 0;
    const switched: Array<{ id: string; slug: string; name: string }> = [];
    const skipped: Array<{ id: string; slug: string; name: string; openPayments: number }> = [];

    for (const r of restaurants) {
      if (r.collectsToPlatform && !r.manualPaymentCheck) {
        alreadyOn += 1;
        continue;
      }
      const openPayments = await tx.payment.count({
        where: { restaurantId: r.id, isTest: false, method: 'CARD', status: { in: ['QUEUED', 'AWAITING'] } },
      });
      if (openPayments > 0) {
        skipped.push({ id: r.id, slug: r.slug, name: r.name, openPayments });
        continue;
      }
      await tx.restaurant.update({
        where: { id: r.id },
        data: { collectsToPlatform: true, manualPaymentCheck: false },
      });
      await tx.adminAuditEvent.create({
        data: {
          actorId: input.adminId,
          action: 'COURIER_PLATFORM_CARDS_ON',
          targetType: 'Restaurant',
          targetId: r.id,
          details: { slug: r.slug, fromManualCheck: r.manualPaymentCheck },
        },
      });
      switched.push({ id: r.id, slug: r.slug, name: r.name });
    }

    return { ok: true as const, switched, alreadyOn, skipped };
  });
}
