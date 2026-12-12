import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/lib/api';
import { describeCheckoutError } from '../src/lib/checkoutErrors';
import { courierCheckoutState } from '../src/lib/courierCheckout';
import { heroSteps, STAGE_LABEL, timeline } from '../src/lib/order';
import { groupOrders } from '../src/lib/orderList';
import type { CustomerStage } from '../src/lib/types';

describe('DS Kuryer K4 Mini App checkout & tracking', () => {
  it('keeps legacy taxi behavior unchanged when courier mode is off', () => {
    const s = courierCheckoutState({
      courierQuote: { modeEnabled: false },
      pickup: false,
      walk: false,
      courierPicked: true,
      foodTotalSom: 40_000,
      hasTaxiOptions: true,
    });
    expect(s).toEqual({
      courierMode: false,
      courierPrice: null,
      courierClosed: false,
      courierNeedsPoint: false,
      useCourier: false,
      hideTaxi: false,
      grandTotalSom: 40_000,
      deliveryBlocked: false,
    });
  });

  it('adds courier fee inside zone, hides taxi, and drops fee for pickup/walk', () => {
    const normal = courierCheckoutState({
      courierQuote: { modeEnabled: true, available: true, priceSom: 8_000, taxiBackup: false },
      pickup: false,
      walk: false,
      courierPicked: true,
      foodTotalSom: 40_000,
      hasTaxiOptions: false,
    });
    expect(normal.useCourier).toBe(true);
    expect(normal.hideTaxi).toBe(true);
    expect(normal.grandTotalSom).toBe(48_000);
    expect(normal.deliveryBlocked).toBe(false);

    const walk = courierCheckoutState({
      courierQuote: { modeEnabled: true, available: true, priceSom: 8_000, taxiBackup: false },
      pickup: false,
      walk: true,
      courierPicked: true,
      foodTotalSom: 40_000,
      hasTaxiOptions: false,
    });
    expect(walk.useCourier).toBe(false);
    expect(walk.grandTotalSom).toBe(40_000);

    const pickup = courierCheckoutState({
      courierQuote: { modeEnabled: true, available: true, priceSom: 8_000, taxiBackup: false },
      pickup: true,
      walk: false,
      courierPicked: true,
      foodTotalSom: 40_000,
      hasTaxiOptions: false,
    });
    expect(pickup.useCourier).toBe(false);
    expect(pickup.grandTotalSom).toBe(40_000);
  });

  it('adds no courier fee until the customer taps the courier tile', () => {
    const s = courierCheckoutState({
      courierQuote: { modeEnabled: true, available: true, priceSom: 8_000, taxiBackup: false },
      pickup: false, walk: false, courierPicked: false, foodTotalSom: 40_000, hasTaxiOptions: false,
    });
    expect(s.useCourier).toBe(false);
    expect(s.hideTaxi).toBe(true);
    expect(s.grandTotalSom).toBe(40_000);
  });

  it('blocks delivery when NO_COURIER while leaving pickup and walking open', () => {
    const blocked = courierCheckoutState({
      courierQuote: { modeEnabled: true, available: false, reason: 'NO_COURIER', taxiBackup: false },
      pickup: false,
      walk: false,
      courierPicked: true,
      foodTotalSom: 35_000,
      hasTaxiOptions: false,
    });
    expect(blocked.courierClosed).toBe(true);
    expect(blocked.hideTaxi).toBe(true);
    expect(blocked.deliveryBlocked).toBe(true);

    const pickup = courierCheckoutState({
      courierQuote: { modeEnabled: true, available: false, reason: 'NO_COURIER', taxiBackup: false },
      pickup: true,
      walk: false,
      courierPicked: true,
      foodTotalSom: 35_000,
      hasTaxiOptions: false,
    });
    expect(pickup.deliveryBlocked).toBe(false);
  });

  it('tracks COURIER_* stages cleanly across hero, timeline and active grouping', () => {
    for (const s of ['COURIER_SEARCHING', 'COURIER_ASSIGNED', 'COURIER_ON_WAY'] as const) {
      expect(STAGE_LABEL[s]).toBeTruthy();
      expect(heroSteps(s)?.map(x => `${x.state}:${x.label}`)).toEqual([
        'done:To‘lov',
        'done:Tayyor',
        'current:Yetkazilmoqda',
      ]);
    }
    const tl = timeline({ stage: 'COURIER_ON_WAY', deliveryMode: 'COURIER' });
    expect(tl.map(s => `${s.key}:${s.state}`)).toContain('COURIER_ASSIGNED:done');
    expect(tl.map(s => `${s.key}:${s.state}`)).toContain('COURIER_ON_WAY:current');

    const g = groupOrders([
      { id: 's', stage: 'COURIER_SEARCHING' as CustomerStage, createdAt: '2026-12-04T10:00:00Z' },
      { id: 'w', stage: 'COURIER_ON_WAY' as CustomerStage, createdAt: '2026-12-04T09:00:00Z' },
    ]);
    expect(g.active.map(x => x.id)).toEqual(['w', 's']);
  });

  it('maps HOZIR_KURYER_YOQ and KURYER_ZONA_TASHQARISIDA cleanly', () => {
    expect(describeCheckoutError(new ApiError(409, 'HOZIR_KURYER_YOQ')).kind).toBe('NO_COURIER');
    expect(describeCheckoutError(new ApiError(409, 'KURYER_ZONA_TASHQARISIDA')).kind).toBe('NO_COURIER');
  });
});
