import { describe, expect, it } from 'vitest';
import { anchorOf, paymentRemainingSeconds, windowMinutes } from '../src/lib/order';
import { deliveryChosen, keepTaxi } from '../src/lib/taxi';

const A = { id: 'a', name: 'Alfa Taksi' };
const B = { id: 'b', name: 'Beta Taksi' };

describe('paymentRemainingSeconds', () => {
  const anchor = anchorOf('2026-10-24T10:00:00.000Z', 1000);
  const expires = '2026-10-24T10:10:00.000Z';
  it('counts down on the server clock plus the time elapsed since the response', () => {
    expect(paymentRemainingSeconds(expires, anchor, 1000)).toBe(600);
    expect(paymentRemainingSeconds(expires, anchor, 1000 + 61_500)).toBe(539); // 538.5 s left, rounded up
  });
  it('goes to zero and negative once the window is over', () => {
    expect(paymentRemainingSeconds(expires, anchor, 1000 + 600_000)).toBe(0);
    expect(paymentRemainingSeconds(expires, anchor, 1000 + 605_000)).toBe(-5);
  });
  it('is null without a deadline', () => {
    expect(paymentRemainingSeconds(null, anchor, 1000)).toBeNull();
    expect(paymentRemainingSeconds('nonsense', anchor, 1000)).toBeNull();
  });
});

describe('windowMinutes', () => {
  it('names the window in whole minutes, rounded up', () => {
    expect(windowMinutes(600)).toBe(10);
    expect(windowMinutes(90)).toBe(2);
    expect(windowMinutes(30)).toBe(1);
  });
  it('falls back when the server did not send it', () => {
    expect(windowMinutes(null)).toBe(10);
    expect(windowMinutes(undefined)).toBe(10);
    expect(windowMinutes(0)).toBe(10);
  });
});

describe('keepTaxi', () => {
  it('keeps the customer’s own pick while it is still offered', () => {
    expect(keepTaxi([A, B], 'b')).toBe('b');
    expect(keepTaxi([A, B], 'gone')).toBeNull();
  });
  it('never picks for the customer, not even a single service', () => {
    expect(keepTaxi([A], null)).toBeNull();
    expect(keepTaxi([], null)).toBeNull();
  });
});

describe('deliveryChosen', () => {
  const none = { pickup: false, walk: false, carriers: true, courierOffered: false, courierPicked: false, taxiId: null };
  it('starts unanswered; any tap answers it', () => {
    expect(deliveryChosen(none)).toBe(false);
    expect(deliveryChosen({ ...none, pickup: true })).toBe(true);
    expect(deliveryChosen({ ...none, walk: true })).toBe(true);
    expect(deliveryChosen({ ...none, taxiId: 'a' })).toBe(true);
  });
  it('an answer that is no longer on offer does not count', () => {
    expect(deliveryChosen({ ...none, taxiId: 'a', carriers: false })).toBe(false); // the pin moved next to the restaurant
    expect(deliveryChosen({ ...none, walk: true, carriers: false })).toBe(true);
    expect(deliveryChosen({ ...none, courierOffered: true, taxiId: 'a' })).toBe(false); // the taxi tile was replaced by the DS courier
    expect(deliveryChosen({ ...none, courierPicked: true })).toBe(false);              // and the other way round
    expect(deliveryChosen({ ...none, courierOffered: true, courierPicked: true })).toBe(true);
  });
});

