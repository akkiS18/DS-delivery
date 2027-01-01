import { describe, expect, it, vi } from 'vitest';
import * as c from '../src/admin-desktop/core/control';
import type { BoardCourier } from '../src/admin-desktop/core/types';
import { dsShareSom } from '../../../src/modules/courier/pricing';
import { fareOf } from '../../../src/modules/courier/km-tariff';
import { surgeExtraSom } from '../../../src/modules/courier/surge';

vi.mock('../../../src/lib/db', () => ({ db: {} })); // only the server's pure sums are used here
vi.mock('../../../src/modules/support/service', () => ({ isSupportAdmin: () => true }));

const now = Date.parse('2027-01-01T12:00:00Z');
const courier = (p: Partial<c.CourierFull> = {}): c.CourierFull => ({ id: 'c', name: 'Jasur', phone: '+998900002241', transport: 'MOTO', isActive: true, vehicleModel: 'Honda', vehicleColor: 'qora', vehiclePlate: ' ', driverPhotoUrl: null, vehiclePhotoUrl: null, cashLimitSom: null, effectiveCashLimitSom: 300_000, isOnline: false, lastSeenAt: null, createdAt: '2026-12-01T00:00:00Z', blockedUntil: null, activeStrikes: 0, dutyOffReason: null, mockSeenAt: null, ...p });
const live = (p: object): BoardCourier => ({ state: 'ONLINE', active: [], activeCount: 0, ...p }) as unknown as BoardCourier;
const way = (p: Partial<c.Delivery> = {}): c.Delivery => ({ id: 'd', orderId: 'o', orderCode: 'F9R3C', orderStatus: 'READY', status: 'PICKED_UP', roundNo: 1, searchStartedAt: '', assignedAt: null, pickedUpAt: null, deliveredAt: null, deliveryFeeSom: 14_000, dsShareSom: 1000, suspiciousDelivery: false, deliveredDistanceM: null, paymentMethod: 'CARD', foodTotalSom: 64_000, isTest: false, restaurant: { id: 'r', name: 'R' }, delivery: { addressText: '', phone: null }, courier: { id: 'c', name: 'J', phone: '' }, courierLastLocationAt: null, silentAlertedAt: null, silentEscalatedAt: null, lateAlertedAt: null, lostAt: null, lostDebtSom: null, mockDetected: false, customerDisputeAt: null, stats: null, ...p });
const shop = (p: Partial<c.RestaurantFull> = {}): c.RestaurantFull => ({ id: 'r', slug: 'r', name: 'Turon', isActive: true, isPaused: false, staffLinked: true, hasPassword: true, hasFinancePin: true, enabledCards: 1, pendingCards: 0, phone: '+998', phone2: null, address: null, pausedUntil: null, pauseReason: null, ...p });
const slide = (id: string, position: number, p: Partial<c.Slide> = {}): c.Slide => ({ id, title: id, position, isActive: true, restaurantId: null, restaurantName: null, promotionId: null, promotionTitle: null, hasImage: true, imageVersion: 1, live: true, headline: null, subline: null, tone: null, productId: null, productName: null, cutoutVersion: null, ...p });

describe('the sums shown before saving are the sums of the server', () => {
  it('by kilometres, with the surge and the share of DS', () => {
    for (const m of [1, 300, 1249, 1250, 3200, 3571, 8400, 10_300, 47_777]) for (const perKm of [500, 3500, 4500, 4750]) for (const min of [0, 10_000]) expect(c.kmFare(m, perKm, min)).toBe(fareOf({ enabled: true, insideSom: 1, outsideSom: perKm, minSom: min, courierMaxM: 0 }, m, [40, 65], []).som);
    for (const som of [0, 10_000, 10_500, 11_500, 36_000, 99_500]) {
      for (const percent of c.SURGE_PERCENTS) expect(c.surged(som, percent)).toBe(som + surgeExtraSom(som, { percent }));
      for (const percent of [0, 10, 15, 50]) expect(c.dsShare(som, percent)).toBe(dsShareSom(som, percent));
    }
  });
});

describe('a courier in one line', () => {
  it('switched off and blocked come before everything, then the order he carries', () => {
    const busy = live({ active: [{ orderCode: 'F9R3C', status: 'PICKED_UP' }], activeCount: 3 });
    expect(c.courierState(courier({ isActive: false, blockedUntil: '2999-01-01T00:00:00Z' }), busy, now).text).toBe('Öçirilgan');
    expect(c.courierState(courier({ blockedUntil: '2100-01-01T00:00:00Z' }), busy, now)).toEqual({ dot: 'red', text: 'Bloklangan, özingiz oçguningizça' });
    expect(c.courierState(courier({ blockedUntil: '2026-12-31T00:00:00Z' }), busy, now)).toEqual({ dot: 'blue', text: 'F9R3C: mijozga ketyapti, yana 2 ta' });
  });
  it('an old place is not called free', () => {
    expect(c.courierState(courier({ isOnline: true }), live({ state: 'GPS_STALE' }), now).dot).toBe('amber');
    expect(c.courierState(courier({ isOnline: true }), live({}), now).text).toBe('Böş, liniyada');
    expect(c.courierState(courier({ lastSeenAt: '2027-01-01T09:00:00Z' }), null, now).text).toBe('Liniyada emas, 3 soat oldin körilgan');
    expect(c.courierState(courier(), null, now).text).toBe('Ilovaga hali kirmagan');
  });
  it('the vehicle leaves out empty parts, on foot has none', () => { expect(c.vehicleText(courier())).toBe('qora, Honda'); expect(c.vehicleText(courier({ transport: 'FOOT' }))).toBe(''); });
});

describe('a delivery', () => {
  it('warns about silence and lateness only while it runs, about a dispute always', () => {
    const t = { silentAlertedAt: 'x', silentEscalatedAt: 'x', lateAlertedAt: 'x', customerDisputeAt: 'x' };
    expect(c.deliveryWarnings(way(t))).toHaveLength(3);
    expect(c.deliveryWarnings(way({ ...t, status: 'DELIVERED' })).map(x => x.text)).toEqual(['Mijoz «olmadim» dedi']);
  });
  it('hands over before pick-up only, is lost only with a courier, and cash food is no debt', () => {
    expect([way({ status: 'ASSIGNED' }), way(), way({ status: 'DELIVERED' })].map(c.canAssign)).toEqual([true, false, false]);
    expect([way(), way({ courier: null }), way({ status: 'SEARCHING' })].map(c.canLose)).toEqual([true, false, false]);
    expect([c.lostDebt(way()), c.lostDebt(way({ paymentMethod: 'CASH' }))]).toEqual([64_000, 0]);
  });
});

describe('what was typed', () => {
  it('money: nothing is null, a wrong text is not a number and never passes a range', () => {
    expect(c.typedSom('')).toBeNull(); expect(c.typedSom('200 000')).toBe(200_000); expect(c.typedSom('20k')).toBeNaN();
    expect([c.within(c.typedSom('20k'), c.KM_RATE), c.within(null, c.KM_RATE), c.within(500, c.KM_RATE), c.within(499, c.KM_RATE)]).toEqual([false, false, true, false]);
  });
  it('kilometres, a phone, a point', () => {
    expect([c.typedKm(''), c.typedKm('7,5'), c.typedKm('0.2'), c.typedKm('abc')]).toEqual([0, 7500, null, null]);
    expect([c.typedPhone('90 123 45 67'), c.typedPhone('+998 90 123-45-67'), c.typedPhone('1234')]).toEqual(['+998901234567', '+998901234567', null]);
    expect(c.typedPoint('40.0304, 65.6672')).toEqual({ lat: 40.0304, lng: 65.6672 }); expect(c.typedPoint('40, 65')).toBeNull();
  });
  it('the fee: limits, and the free line is a waived line', () => {
    expect(c.feeBody('FREE', '', '5 000')).toEqual({ mode: 'LINE', lineSom: 5000, lineWaived: true });
    expect([c.feeBody('LINE', '', '900'), c.feeBody('PERCENT', '26', ''), c.feeBody('PERCENT', '7.555', ''), c.feeBody('PERCENT', '', '')]).toEqual([null, null, null, null]);
    expect(c.feeBody('PERCENT', '7,5', '')).toEqual({ mode: 'PERCENT', percent: 7.5 });
    expect([c.feePick({ mode: 'LINE', percentBp: 0, lineWaived: true }), c.feePick({ mode: 'LINE', percentBp: 0 })]).toEqual(['FREE', 'LINE']);
  });
});

describe('a restaurant', () => {
  it('is stopped, closed for a while or open', () => {
    expect(c.shopState(shop({ isActive: false, isPaused: true })).dot).toBe('red');
    expect(c.shopState(shop({ isPaused: true, pauseReason: 'HOLIDAY', pausedUntil: '2027-01-04T05:00:00Z' }))).toEqual({ dot: 'amber', text: 'Bayramda yopiq, 4-yanvar 10:00 gaça' });
    expect(c.shopState(shop({ isPaused: true })).text).toBe('Vaqtinça yopiq');
    expect([c.shopOpen(shop()), c.shopOpen(shop({ isPaused: true })), c.shopOpen(shop({ isActive: false }))]).toEqual([true, false, false]);
  });
  it('can open from tomorrow to the seventh day, over the end of a year too', () => {
    expect(c.openDays('2026-12-30')).toEqual(['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06']);
    expect(c.openDayText('2026-12-31', '2026-12-30')).toMatch(/^Ertaga, /); expect(c.weekday('2027-01-04')).toBe('Duşanba');
  });
  it('names only what stops orders', () => expect(c.shopMissing(shop({ phone: null, hasFinancePin: false, staffLinked: false, enabledCards: 0 }))).toEqual(['telefoni yöq', 'faol kartasi yöq']));
  it('a refused removal offers no button and says why', () => {
    expect(c.removalText({ result: 'BLOCKED', reason: 'OPEN_ORDERS', count: 2 })).toMatchObject({ go: null, text: expect.stringContaining('2 ta buyurtma') });
    expect(c.removalText({ result: 'ARCHIVE', orders: 9, dueSom: 45_000 }).text).toContain('tölanmagan komissiya');
  });
});

describe('slides', () => {
  const list = [slide('a', 0), slide('b', 1), slide('c', 2), slide('d', 3)];
  it('a moved one renumbers only those between', () => {
    const m = c.moved(list, 'a', 2);
    expect(m.list.map(s => s.id)).toEqual(['b', 'c', 'a', 'd']);
    expect(m.changed).toEqual([{ id: 'b', position: 0 }, { id: 'c', position: 1 }, { id: 'a', position: 2 }]);
  });
  it('the edges and an unknown one change nothing, gaps are closed', () => {
    expect(c.moved(list, 'a', -1).changed).toEqual([]); expect(c.moved(list, 'd', 9).changed).toEqual([]); expect(c.moved(list, 'x', 1).changed).toEqual([]);
    expect(c.moved([slide('a', 0), slide('b', 7)], 'a', 0).changed).toEqual([{ id: 'b', position: 1 }]);
  });
  it('a switched on slide that customers do not get is said so', () => {
    expect(c.slideState(slide('a', 0, { live: false })).text).toBe('Yoqilgan, lekin körinmaydi');
    expect(c.slideState(slide('a', 0, { hasImage: false, live: false })).tone).toBe('bad');
  });
});
