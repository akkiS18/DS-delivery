import type { CourierBalanceSummary } from './runtime-rules.js';

/**
 * DS Kuryer K5: pure accounting calculations (no database).
 * Every money change appends a CourierLedgerEntry with signed integer deltas across three running buckets:
 *  - cardEarningDeltaSom: card delivery net fee (+DELIVERY_CARD, +DELIVERY_NO_SHOW, -PAYOUT)
 *  - cashFoodDeltaSom: food cash collected by courier for DS (+DELIVERY_CASH, -CASH_HANDOVER)
 *  - dsShareDebtDeltaSom: DS's rounded share owed by courier from cash-fee orders (+DELIVERY_CASH, -CASH_HANDOVER, -PAYOUT)
 */

export type LedgerEntryKind =
  | 'DELIVERY_CARD'
  | 'DELIVERY_CASH'
  | 'DELIVERY_NO_SHOW'
  | 'CASH_HANDOVER'
  | 'PAYOUT'
  /** K8: food cost of an order the courier vanished with (added to dsShareDebtDeltaSom = his debt, netted from payouts). */
  | 'LOST_ORDER';

export interface LedgerSums {
  cardEarningDeltaSom: number;
  cashFoodDeltaSom: number;
  dsShareDebtDeltaSom: number;
}

export function deliveryLedgerDeltas(input: {
  status: 'DELIVERED' | 'NO_SHOW';
  deliveryFeeSom: number;
  dsShareSom: number;
  foodCashSom: number;
  feeCashSom: number;
}): { kind: 'DELIVERY_CARD' | 'DELIVERY_CASH' | 'DELIVERY_NO_SHOW' } & LedgerSums {
  const courierNet = Math.max(0, input.deliveryFeeSom - input.dsShareSom);
  if (input.status === 'NO_SHOW') {
    return {
      kind: 'DELIVERY_NO_SHOW',
      cardEarningDeltaSom: courierNet,
      cashFoodDeltaSom: 0,
      dsShareDebtDeltaSom: 0,
    };
  }
  if (input.feeCashSom > 0) {
    // He keeps what he took at the door. All of the fee there: he owes DS its share. A part of it (the rest is on the card): DS owes him the remainder.
    const dueSom = input.deliveryFeeSom - input.dsShareSom - input.feeCashSom;
    return {
      kind: 'DELIVERY_CASH',
      cardEarningDeltaSom: Math.max(0, dueSom),
      cashFoodDeltaSom: 0,
      dsShareDebtDeltaSom: Math.max(0, -dueSom),
    };
  }
  return {
    kind: 'DELIVERY_CARD',
    cardEarningDeltaSom: courierNet,
    cashFoodDeltaSom: 0,
    dsShareDebtDeltaSom: 0,
  };
}

export function summarizeCourierLedger(input: {
  sums: LedgerSums;
  earnedTodaySom: number;
  cashLimitSom: number;
}): CourierBalanceSummary {
  const cardEarningDueSom = Math.max(0, input.sums.cardEarningDeltaSom);
  const cashFoodHeldSom = Math.max(0, input.sums.cashFoodDeltaSom);
  const dsShareDebtSom = Math.max(0, input.sums.dsShareDebtDeltaSom);
  const cashHeldTotalSom = cashFoodHeldSom + dsShareDebtSom;
  const netPayoutDueSom = Math.max(0, cardEarningDueSom - dsShareDebtSom);
  return {
    earnedTodaySom: input.earnedTodaySom,
    cashFoodHeldSom,
    dsShareDebtSom,
    cashHeldTotalSom,
    cardEarningDueSom,
    netPayoutDueSom,
    cashLimitSom: input.cashLimitSom,
    cashBlocked: false,
  };
}

export function planCashHandover(input: {
  cashFoodHeldSom: number;
  dsShareDebtSom: number;
  amountSom: number;
}): { cashFoodDeltaSom: number; dsShareDebtDeltaSom: number; foodPaidSom: number; sharePaidSom: number } {
  if (!Number.isInteger(input.amountSom) || input.amountSom <= 0) {
    throw new Error('SUMMA_NOTOGRI');
  }
  const held = input.cashFoodHeldSom + input.dsShareDebtSom;
  if (input.amountSom > held) {
    throw new Error('SUMMA_ORTIQCHA');
  }
  const foodPaidSom = Math.min(input.cashFoodHeldSom, input.amountSom);
  const sharePaidSom = input.amountSom - foodPaidSom;
  return {
    cashFoodDeltaSom: -foodPaidSom,
    dsShareDebtDeltaSom: -sharePaidSom,
    foodPaidSom,
    sharePaidSom,
  };
}

export type PayoutPlan =
  | { ok: false; reason: 'NOTHING_DUE'; payoutSom: 0 }
  | { ok: false; reason: 'CHANGED'; payoutSom: number }
  | { ok: true; payoutSom: number; shareOffsetSom: number; cardEarningDeltaSom: number; dsShareDebtDeltaSom: number };

export function planCourierPayout(input: {
  cardEarningDueSom: number;
  dsShareDebtSom: number;
  expectedSom: number;
}): PayoutPlan {
  const shareOffsetSom = Math.min(input.cardEarningDueSom, input.dsShareDebtSom);
  const payoutSom = input.cardEarningDueSom - shareOffsetSom;
  if (payoutSom <= 0) {
    return { ok: false, reason: 'NOTHING_DUE', payoutSom: 0 };
  }
  if (payoutSom !== input.expectedSom) {
    return { ok: false, reason: 'CHANGED', payoutSom };
  }
  return {
    ok: true,
    payoutSom,
    shareOffsetSom,
    cardEarningDeltaSom: -(payoutSom + shareOffsetSom),
    dsShareDebtDeltaSom: -shareOffsetSom,
  };
}
