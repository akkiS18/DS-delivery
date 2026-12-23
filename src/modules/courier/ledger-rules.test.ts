import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deliveryLedgerDeltas,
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
  // Card +10k, Cash +50k food & +2k debt, NoShow +7k => cardDue 17k, cashHeld 52k, netPayout 15k
  const s1 = summarizeCourierLedger({
    sums: { cardEarningDeltaSom: 17_000, cashFoodDeltaSom: 50_000, dsShareDebtDeltaSom: 2_000 },
    earnedTodaySom: 24_000,
    cashLimitSom: 300_000,
  });
  assert.equal(s1.cashFoodHeldSom, 50_000);
  assert.equal(s1.dsShareDebtSom, 2_000);
  assert.equal(s1.cashHeldTotalSom, 52_000);
  assert.equal(s1.cardEarningDueSom, 17_000);
  assert.equal(s1.netPayoutDueSom, 15_000);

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

test('a part of the way at the door: DS owes the courier the remainder, or he owes DS what is over his own part', () => {
  const at = (feeCashSom: number) => deliveryLedgerDeltas({ status: 'DELIVERED', deliveryFeeSom: 20_000, dsShareSom: 2_000, foodCashSom: 0, feeCashSom });
  assert.deepEqual(at(5_500), { kind: 'DELIVERY_CASH', cardEarningDeltaSom: 12_500, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 0 });
  assert.deepEqual(at(19_000), { kind: 'DELIVERY_CASH', cardEarningDeltaSom: 0, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 1_000 });
  assert.deepEqual(at(20_000), { kind: 'DELIVERY_CASH', cardEarningDeltaSom: 0, cashFoodDeltaSom: 0, dsShareDebtDeltaSom: 2_000 });
});
