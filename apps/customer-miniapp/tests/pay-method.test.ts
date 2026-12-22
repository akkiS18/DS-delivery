import { describe, expect, it } from 'vitest';
import { chosenMethod, methodChoices } from '../src/lib/payMethod';
import { needsAttention, nextAction } from '../src/lib/orderList';
import type { PaymentOptions } from '../src/lib/types';

const opts = (card: PaymentOptions['card']['state'], cash: PaymentOptions['cash']): PaymentOptions => ({ card: { state: card }, cash });
const CASH_OK = { available: true, maxSom: 1_000_000 };

describe('payment method choices at checkout', () => {
  it('nothing is ever chosen for the customer, whatever is offered (owner 2026-12-22)', () => {
    for (const o of [null, undefined, opts('FREE', CASH_OK), opts('BUSY', CASH_OK), opts('NONE', CASH_OK), opts('FREE', { available: false, reason: 'OFF' })]) expect(chosenMethod(null, o)).toBeNull();
  });
  it('no server advice: card only, and it still has to be tapped', () => {
    expect(methodChoices(null)).toEqual({ card: true, cash: false, cardBusy: false, cashNote: null });
    expect(methodChoices(undefined).cash).toBe(false);
    expect(chosenMethod('CARD', null)).toBe('CARD');
  });
  it('what the customer tapped counts while it is offered', () => {
    const free = opts('FREE', CASH_OK); const busy = opts('BUSY', CASH_OK);
    expect(methodChoices(free)).toMatchObject({ card: true, cash: true, cardBusy: false });
    expect(methodChoices(busy)).toMatchObject({ card: true, cash: true, cardBusy: true });
    for (const o of [free, busy]) { expect(chosenMethod('CASH', o)).toBe('CASH'); expect(chosenMethod('CARD', o)).toBe('CARD'); }
  });
  it('a choice that is no longer offered is no answer: it never turns into the other way to pay', () => {
    for (const cash of [{ available: false, reason: 'OFF' as const }, { available: false, reason: 'TOO_LARGE' as const, maxSom: 1_000_000 }]) {
      const o = opts('BUSY', cash);
      expect(methodChoices(o).cash).toBe(false);
      expect(chosenMethod('CASH', o)).toBeNull();
    }
    expect(methodChoices(opts('FREE', { available: false, reason: 'TOO_LARGE', maxSom: 1 })).cashNote).toMatch(/summa/);
    expect(methodChoices(opts('NONE', CASH_OK))).toMatchObject({ card: false, cash: true });
    expect(chosenMethod('CARD', opts('NONE', CASH_OK))).toBeNull();
  });
  it('no card and no cash: the card is kept so the server can give the real reason', () => {
    expect(methodChoices(opts('NONE', { available: false, reason: 'OFF' })).card).toBe(true);
  });
});

describe('orders list for a cash order', () => {
  it('a pending cash order is "Kutilmoqda", not a payment the customer has to make', () => {
    expect(nextAction('PAYMENT_PENDING', 'CASH')).toBe('Kutilmoqda');
    expect(nextAction('PAYMENT_PENDING', 'CARD')).toBe('To‘lash');
    expect(needsAttention('PAYMENT_PENDING', 'CASH')).toBe(false);
    expect(needsAttention('PAYMENT_PENDING', 'CARD')).toBe(true);
    expect(needsAttention('NEEDS_HELP', 'CASH')).toBe(true);
  });
});
