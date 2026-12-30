import type { CourierBalanceSummary } from './runtime-rules.js';

/**
 * DS Kuryer K5: pure accounting calculations (no database).
 * Every money change appends a CourierLedgerEntry with signed integer deltas across three running buckets:
 *  - cardEarningDeltaSom: card delivery net fee (+DELIVERY_CARD, +DELIVERY_NO_SHOW, -PAYOUT)
 *  - cashFoodDeltaSom: food cash collected by courier for DS (+DELIVERY_CASH, -CASH_HANDOVER)
 *  - dsShareDebtDeltaSom: DS's rounded share owed by courier from cash-fee orders (+DELIVERY_CASH, -CASH_HANDOVER, -PAYOUT)
 *
 * Owner 2026-12-30: for people there is ONE account, like in Yandex: balance = card - food - share (accountBalanceSom). DS's share comes off it, card
 * money and top-ups go onto it, the courier may take it out or leave it. Below zero is only a warning: nothing here or in dispatch stops his work.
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

/** What the courier has with DS right now; below zero = he owes DS. The three buckets are only bookkeeping and may each have any sign. */
export function accountBalanceSom(sums: LedgerSums): number {
  return sums.cardEarningDeltaSom - sums.cashFoodDeltaSom - sums.dsShareDebtDeltaSom;
}

/** The largest single top-up or withdrawal: a guard against a mistyped zero. */
export const ACCOUNT_MOVE_MAX_SOM = 10_000_000;

export type AccountMove = 'TOPUP' | 'WITHDRAW';

/** A top-up is booked as money received from the courier (CASH_HANDOVER), a withdrawal as money sent to him (PAYOUT): no new kinds in the ledger. */
export function planAccountMove(input: { move: AccountMove; amountSom: number; balanceSom: number }): { kind: 'CASH_HANDOVER' | 'PAYOUT' } & LedgerSums {
  if (!Number.isInteger(input.amountSom) || input.amountSom <= 0 || input.amountSom > ACCOUNT_MOVE_MAX_SOM) throw new Error('SUMMA_NOTOGRI');
  if (input.move === 'TOPUP') return { kind: 'CASH_HANDOVER', cardEarningDeltaSom: input.amountSom, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 0 };
  if (input.amountSom > input.balanceSom) throw new Error('HISOBDA_YETARLI_EMAS');
  return { kind: 'PAYOUT', cardEarningDeltaSom: -input.amountSom, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 0 };
}

export type AccountLineKind = 'CARD' | 'CASH' | 'NO_SHOW' | 'LOST' | 'TOPUP' | 'WITHDRAW';
const LINE_KIND: Record<LedgerEntryKind, AccountLineKind> = {
  DELIVERY_CARD: 'CARD', DELIVERY_CASH: 'CASH', DELIVERY_NO_SHOW: 'NO_SHOW', LOST_ORDER: 'LOST', CASH_HANDOVER: 'TOPUP', PAYOUT: 'WITHDRAW',
};

/** One line of the account's history. For a delivery `amountSom` = `cardSom` (what came onto the account) - `dsShareSom` (what DS took). */
export function accountLine(e: { kind: string; dsShareSom: number | null } & LedgerSums): { kind: AccountLineKind; amountSom: number; cardSom: number; dsShareSom: number } {
  const kind = LINE_KIND[e.kind as LedgerEntryKind];
  const amountSom = accountBalanceSom(e);
  if (kind !== 'CARD' && kind !== 'CASH' && kind !== 'NO_SHOW') return { kind, amountSom, cardSom: 0, dsShareSom: 0 };
  const dsShareSom = e.dsShareSom ?? 0;
  return { kind, amountSom, cardSom: Math.max(0, amountSom + dsShareSom), dsShareSom };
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

/**
 * The account as the apps read it. `balanceSom` is the whole truth. The older fields say the same with two numbers of which one is always 0, so an app
 * installed before 2026-12-30 no longer shows a debt and an earning side by side: cardEarningDue = netPayoutDue = above zero, dsShareDebt = cashHeldTotal = below zero.
 */
export function summarizeCourierLedger(input: {
  sums: LedgerSums;
  earnedTodaySom: number;
  cashLimitSom: number;
}): CourierBalanceSummary {
  const balanceSom = accountBalanceSom(input.sums);
  const above = Math.max(0, balanceSom);
  const below = Math.max(0, -balanceSom);
  return {
    balanceSom,
    earnedTodaySom: input.earnedTodaySom,
    cashFoodHeldSom: 0,
    dsShareDebtSom: below,
    cashHeldTotalSom: below,
    cardEarningDueSom: above,
    netPayoutDueSom: above,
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
