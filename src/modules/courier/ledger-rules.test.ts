import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountBalanceSom,
  accountLine,
  deliveryLedgerDeltas,
  planAccountMove,
  planCashHandover,
  planCourierPayout,
  summarizeCourierLedger,
} from './ledger-rules.js';

test('deliveryLedgerDeltas splits card, cash, and no-show accurately', () => {
  assert.deepEqual(
    deliveryLedgerDeltas({ status: 'DELIVERED', deliveryFeeSom: 12_000, dsShareSom: 2_000, foodCashSom: 0, feeCashSom: 0 }),
    { kind: 'DELIVERY_CARD', cardEarningDeltaSom: 10_000, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 0 },
  );
  assert.deepEqual(
    deliveryLedgerDeltas({ status: 'DELIVERED', deliveryFeeSom: 8_000, dsShareSom: 1_000, foodCashSom: 45_000, feeCashSom: 8_000 }),
    { kind: 'DELIVERY_CASH', cardEarningDeltaSom: 0, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 1_000 },
  );
  assert.deepEqual(
    deliveryLedgerDeltas({ status: 'NO_SHOW', deliveryFeeSom: 8_000, dsShareSom: 1_000, foodCashSom: 45_000, feeCashSom: 8_000 }),
    { kind: 'DELIVERY_NO_SHOW', cardEarningDeltaSom: 7_000, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 0 },
  );
});

test('summarizeCourierLedger + planCashHandover + planCourierPayout reconcile every som', () => {
  // Card +17k, old food cash 50k and 2k of DS's share on him => one account: 35k below zero, shown to older apps as one debt and no earning
  const s1 = summarizeCourierLedger({
    sums: { cardEarningDeltaSom: 17_000, cashFoodDeltaSom: 50_000, dsShareDebtDeltaSom: 2_000 },
    earnedTodaySom: 24_000,
    cashLimitSom: 300_000,
  });
  assert.deepEqual(
    [s1.balanceSom, s1.cashFoodHeldSom, s1.dsShareDebtSom, s1.cashHeldTotalSom, s1.cardEarningDueSom, s1.netPayoutDueSom, s1.cashBlocked],
    [-35_000, 0, 35_000, 35_000, 0, 0, false],
  );

  // Handover 51_000 -> clears all 50_000 food cash first and 1_000 DS share debt
  assert.throws(() => planCashHandover({ cashFoodHeldSom: 50_000, dsShareDebtSom: 2_000, amountSom: 0 }), /SUMMA_NOTOGRI/);
  assert.throws(() => planCashHandover({ cashFoodHeldSom: 50_000, dsShareDebtSom: 2_000, amountSom: 53_000 }), /SUMMA_ORTIQCHA/);
  const ho = planCashHandover({ cashFoodHeldSom: 50_000, dsShareDebtSom: 2_000, amountSom: 51_000 });
  assert.deepEqual(ho, { cashFoodDeltaSom: -50_000, dsShareDebtDeltaSom: -1_000, foodPaidSom: 50_000, sharePaidSom: 1_000 });

  // Remaining: cardDue 17_000, debt 1_000 -> payout should be 16_000
  const changed = planCourierPayout({ cardEarningDueSom: 17_000, dsShareDebtSom: 1_000, expectedSom: 15_000 });
  assert.deepEqual(changed, { ok: false, reason: 'CHANGED', payoutSom: 16_000 });

  const paid = planCourierPayout({ cardEarningDueSom: 17_000, dsShareDebtSom: 1_000, expectedSom: 16_000 });
  assert.deepEqual(paid, { ok: true, payoutSom: 16_000, shareOffsetSom: 1_000, cardEarningDeltaSom: -17_000, dsShareDebtDeltaSom: -1_000 });

  const empty = planCourierPayout({ cardEarningDueSom: 0, dsShareDebtSom: 0, expectedSom: 1 });
  assert.deepEqual(empty, { ok: false, reason: 'NOTHING_DUE', payoutSom: 0 });
});

test('the owner\'s example: 20 000 put in, DS share taken from it, card money added, below zero is only a number', () => {
  const sums = { cardEarningDeltaSom: 0, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 0 };
  const add = (d: typeof sums) => { for (const k of ['cardEarningDeltaSom', 'cashFoodDeltaSom', 'dsShareDebtDeltaSom'] as const) sums[k] += d[k]; return accountBalanceSom(sums); };
  const drive = (feeCashSom: number) => add(deliveryLedgerDeltas({ status: 'DELIVERED', deliveryFeeSom: 10_000, dsShareSom: 2_000, foodCashSom: 0, feeCashSom }));
  const move = (m: 'TOPUP' | 'WITHDRAW', amountSom: number) => add(planAccountMove({ move: m, amountSom, balanceSom: accountBalanceSom(sums) }));
  assert.equal(move('TOPUP', 20_000), 20_000);
  assert.equal(drive(10_000), 18_000); // cash: the fee is in his hand, DS takes its 2 000 from the account
  assert.equal(drive(0), 26_000); // card: +10 000 onto the account, -2 000 share
  assert.equal(move('WITHDRAW', 6_000), 20_000);
  assert.throws(() => move('WITHDRAW', 20_001), /HISOBDA_YETARLI_EMAS/);
  assert.equal(move('WITHDRAW', 20_000), 0);
  assert.equal(drive(10_000), -2_000);
  const s = summarizeCourierLedger({ sums, earnedTodaySom: 0, cashLimitSom: 0 });
  assert.deepEqual([s.balanceSom, s.dsShareDebtSom, s.netPayoutDueSom, s.cashBlocked], [-2_000, 2_000, 0, false]);
  assert.throws(() => move('WITHDRAW', 1), /HISOBDA_YETARLI_EMAS/);
  assert.equal(move('TOPUP', 5_000), 3_000);
  for (const bad of [0, -5, 1.5, 10_000_001]) assert.throws(() => move('TOPUP', bad), /SUMMA_NOTOGRI/);
});

test('the screens of apps installed before pay out and take in exactly the one balance', () => {
  const sums = { cardEarningDeltaSom: 17_000, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 1_000 };
  const s = summarizeCourierLedger({ sums, earnedTodaySom: 0, cashLimitSom: 0 });
  const paid = planCourierPayout({ cardEarningDueSom: s.cardEarningDueSom, dsShareDebtSom: s.dsShareDebtSom, expectedSom: s.netPayoutDueSom });
  assert.ok(paid.ok && paid.payoutSom === 16_000);
  assert.equal(accountBalanceSom({ cardEarningDeltaSom: 17_000 + paid.cardEarningDeltaSom, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 1_000 + paid.dsShareDebtDeltaSom }), 0);
  const low = summarizeCourierLedger({ sums: { cardEarningDeltaSom: 4_000, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 9_000 }, earnedTodaySom: 0, cashLimitSom: 0 });
  assert.throws(() => planCashHandover({ cashFoodHeldSom: low.cashFoodHeldSom, dsShareDebtSom: low.dsShareDebtSom, amountSom: 5_001 }), /SUMMA_ORTIQCHA/);
  const ho = planCashHandover({ cashFoodHeldSom: low.cashFoodHeldSom, dsShareDebtSom: low.dsShareDebtSom, amountSom: 5_000 });
  assert.equal(accountBalanceSom({ cardEarningDeltaSom: 4_000, cashFoodDeltaSom: ho.cashFoodDeltaSom, dsShareDebtDeltaSom: 9_000 + ho.dsShareDebtDeltaSom }), 0);
});

test('history lines: card money and the share of DS are told apart and add up to the change', () => {
  const line = (feeCashSom: number, status: 'DELIVERED' | 'NO_SHOW' = 'DELIVERED') =>
    accountLine({ ...deliveryLedgerDeltas({ status, deliveryFeeSom: 20_000, dsShareSom: 2_000, foodCashSom: 0, feeCashSom }), dsShareSom: 2_000 });
  assert.deepEqual(line(0), { kind: 'CARD', amountSom: 18_000, cardSom: 20_000, dsShareSom: 2_000 });
  assert.deepEqual(line(20_000), { kind: 'CASH', amountSom: -2_000, cardSom: 0, dsShareSom: 2_000 });
  assert.deepEqual(line(5_500), { kind: 'CASH', amountSom: 12_500, cardSom: 14_500, dsShareSom: 2_000 });
  assert.deepEqual(line(0, 'NO_SHOW'), { kind: 'NO_SHOW', amountSom: 18_000, cardSom: 20_000, dsShareSom: 2_000 });
  const other = (kind: string, card: number, share: number) => accountLine({ kind, cardEarningDeltaSom: card, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: share, dsShareSom: null });
  assert.deepEqual(other('CASH_HANDOVER', 20_000, 0), { kind: 'TOPUP', amountSom: 20_000, cardSom: 0, dsShareSom: 0 });
  assert.deepEqual(other('CASH_HANDOVER', 0, -1_000), { kind: 'TOPUP', amountSom: 1_000, cardSom: 0, dsShareSom: 0 }); // booked before 2026-12-30
  assert.deepEqual(other('PAYOUT', -17_000, -1_000), { kind: 'WITHDRAW', amountSom: -16_000, cardSom: 0, dsShareSom: 0 });
  assert.deepEqual(other('LOST_ORDER', 0, 45_000), { kind: 'LOST', amountSom: -45_000, cardSom: 0, dsShareSom: 0 });
});

test('a part of the way at the door: DS owes the courier the remainder, or he owes DS what is over his own part', () => {
  const at = (feeCashSom: number) => deliveryLedgerDeltas({ status: 'DELIVERED', deliveryFeeSom: 20_000, dsShareSom: 2_000, foodCashSom: 0, feeCashSom });
  assert.deepEqual(at(5_500), { kind: 'DELIVERY_CASH', cardEarningDeltaSom: 12_500, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 0 });
  assert.deepEqual(at(19_000), { kind: 'DELIVERY_CASH', cardEarningDeltaSom: 0, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 1_000 });
  assert.deepEqual(at(20_000), { kind: 'DELIVERY_CASH', cardEarningDeltaSom: 0, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 2_000 });
});
