import { describe, expect, it } from 'vitest';
import { checkoutStep } from '../src/lib/checkoutStep';
import { flowSteps, orderFace, type FaceInput } from '../src/lib/orderFace';
import type { OrderView } from '../src/lib/types';

type Pay = NonNullable<OrderView['payment']>;
const ins = { cardLast4: '9012', isTest: false, cardNumber: '9860123456789012', recipientUnavailable: false, expiresAt: null };
const card = (x: Partial<Pay> = {}): Pay => ({ status: 'AWAITING', amountSom: 94_000, mode: 'REAL', queued: false, method: 'CARD', instructions: ins, ...x });
const o = (stage: OrderView['stage'], x: Partial<FaceInput> = {}): FaceInput => ({ stage, payment: card(), refund: null, ...x });

describe('orderFace: paying', () => {
  it('asks for money only when there is a card to pay to and time left', () => {
    expect(orderFace(o('PAYMENT_PENDING'), 300)).toBe('PAY');
    expect(orderFace(o('PAYMENT_PENDING'), null)).toBe('PAY'); // the restaurant checks the money itself: no window
    expect(orderFace(o('PAYMENT_PENDING'), 0)).toBe('PAY_OVER');
    expect(orderFace(o('PAYMENT_PENDING'), -5)).toBe('PAY_OVER');
    expect(orderFace(o('PAYMENT_PENDING', { payment: card({ queued: true, instructions: null }) }), null)).toBe('PAY_QUEUED');
    expect(orderFace(o('PAYMENT_PENDING', { payment: card({ instructions: { ...ins, cardNumber: null } }) }), 300)).toBe('PAY_NO_CARD');
    expect(orderFace(o('PAYMENT_PENDING', { payment: card({ instructions: { ...ins, recipientUnavailable: true } }) }), 300)).toBe('PAY_NO_CARD');
  });
  it('a cash order never shows a card', () => {
    expect(orderFace(o('PAYMENT_PENDING', { payment: card({ method: 'CASH', instructions: null }) }), null)).toBe('CASH_WAIT');
  });
  it('paid but not accepted yet is not "cooking"', () => {
    expect(orderFace(o('PREPARING', { awaitingRestaurant: true }), null)).toBe('RESTAURANT_WAIT');
    expect(orderFace(o('PREPARING'), null)).toBe('COOKING');
  });
});

describe('orderFace: the way to the door', () => {
  it('a taxi that was only sent is on the road; "at the door" and "delivered" need a report', () => {
    expect(orderFace(o('TAXI_SENT', { canConfirmReceived: false }), null)).toBe('ROAD');
    expect(orderFace(o('TAXI_SENT', { canConfirmReceived: true }), null)).toBe('DOOR');
    expect(orderFace(o('TAXI_ACCEPTED'), null)).toBe('READY');
    expect(orderFace(o('DELIVERED', { canConfirmReceived: true, canReportNotReceived: true }), null)).toBe('ASK_RECEIVED');
    expect(orderFace(o('DELIVERED', { canConfirmReceived: true, canReportNotReceived: false }), null)).toBe('DONE');
  });
  it('the customer’s own answer wins', () => {
    expect(orderFace(o('TAXI_SENT', { receivedAt: '2026-12-22T14:58:00Z' }), null)).toBe('DONE');
    expect(orderFace(o('DELIVERED', { notReceivedAt: '2026-12-22T14:58:00Z', canConfirmReceived: true }), null)).toBe('NOT_RECEIVED');
    expect(orderFace(o('DELIVERED', { notReceivedAt: '2026-12-22T14:58:00Z', receivedAt: '2026-12-22T15:10:00Z' }), null)).toBe('DONE');
  });
});

describe('orderFace: closed orders', () => {
  const refund = (status: string) => ({ refund: { status, hasReceipt: false } }) as Partial<FaceInput>;
  it('"your money is back" only when it was sent', () => {
    for (const s of ['REQUESTED', 'APPROVED', 'REJECTED', 'DISPUTED']) expect(orderFace(o('CANCELLED', refund(s)), null)).toBe('CANCELLED');
    for (const s of ['SENT', 'CONFIRMED']) expect(orderFace(o('CANCELLED', refund(s)), null)).toBe('REFUND_SENT');
    expect(orderFace(o('CANCELLATION_REQUESTED', refund('REQUESTED')), null)).toBe('REFUND_ASKED');
    expect(orderFace(o('EXPIRED'), null)).toBe('EXPIRED');
  });
});

describe('flowSteps', () => {
  const show = (f: Parameters<typeof flowSteps>[0], pickup = false) => flowSteps(f, pickup)?.map(s => `${s.key}:${s.state}`).join(' ') ?? null;
  it('moves forward and leaves the road out of a pickup', () => {
    expect(show('COOKING')).toBe('PAY:done COOK:current ROAD:todo HOME:todo');
    expect(show('ROAD')).toBe('PAY:done COOK:done ROAD:current HOME:todo');
    expect(show('COOKING', true)).toBe('PAY:done COOK:current HOME:todo');
    expect(show('CANCELLED')).toBeNull();
    expect(show('SEARCHING')).toBeNull();
  });
});

describe('checkoutStep', () => {
  const all = { busy: false, way: true, pickup: false, address: true, pay: true, phone: true };
  it('every missing answer stops the order, for every combination', () => {
    for (let i = 0; i < 64; i++) {
      const x = { busy: Boolean(i & 1), way: Boolean(i & 2), pickup: Boolean(i & 4), address: Boolean(i & 8), pay: Boolean(i & 16), phone: Boolean(i & 32) };
      expect(checkoutStep(x) === 'go').toBe(!x.busy && x.way && x.pay && x.phone && (x.pickup || x.address));
    }
  });
  it('asks in the order of the page', () => {
    expect(checkoutStep({ ...all, way: false, address: false, pay: false, phone: false })).toBe('way');
    expect(checkoutStep({ ...all, address: false, pay: false })).toBe('addr');
    expect(checkoutStep({ ...all, pay: false, phone: false })).toBe('pay');
    expect(checkoutStep({ ...all, phone: false })).toBe('phone');
  });
});

describe('orderFace: a dish ran out', () => {
  const gone = (state: 'ASKED' | 'PAYING' | 'KEPT') => ({ state, missing: [{ itemId: 'i1', name: 'Hod dog', quantity: 1 }], added: [], answerBy: '2026-12-23T10:10:00.000Z', oldTotalSom: 96_000, newTotalSom: null, refundSom: 0, extraSom: 0, refundStatus: null, payment: null });
  it('the question comes before everything else, whatever the order is waiting for', () => {
    expect(orderFace(o('PREPARING', { awaitingRestaurant: true, shortage: gone('ASKED') }), null)).toBe('DISH_GONE');
    expect(orderFace(o('PREPARING', { shortage: gone('ASKED') }), null)).toBe('DISH_GONE');
    expect(orderFace(o('PAYMENT_PENDING', { payment: card({ method: 'CASH', instructions: null }), shortage: gone('ASKED') }), null)).toBe('DISH_GONE');
  });
  it('the difference is paid on the usual screens, and never after its time is over', () => {
    expect(orderFace(o('PREPARING', { shortage: gone('PAYING') }), 200)).toBe('PAY');
    expect(orderFace(o('PREPARING', { shortage: gone('PAYING') }), 0)).toBe('PAY_OVER');
    expect(orderFace(o('PREPARING', { shortage: gone('PAYING'), payment: card({ queued: true, instructions: null }) }), null)).toBe('PAY_QUEUED');
  });
  it('an answered question leaves the order as it was', () => {
    expect(orderFace(o('PREPARING', { awaitingRestaurant: true, shortage: gone('KEPT') }), null)).toBe('RESTAURANT_WAIT');
    expect(orderFace(o('CANCELLED', { shortage: null }), null)).toBe('CANCELLED');
  });
});
