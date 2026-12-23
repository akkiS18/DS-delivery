import { describe, expect, it } from 'vitest';
import { addressChangeText, doorPay, fareChange, fareLine, kmText, knownFare, moneySplit, surgeTexts } from '../src/lib/deliveryFare';
import type { KnownFare, OrderView } from '../src/lib/types';

const fare: KnownFare = { ok: true, som: 17_500, baseSom: 14_500, surchargeSom: 3_000, roadM: 3_620, reason: 'LOAD' };
const plain: KnownFare = { ...fare, som: 14_500, surchargeSom: 0, reason: null };

describe('the price of the way at checkout', () => {
  it('the tile says the price and the road, or honestly why there is none', () => {
    expect(fareLine(plain)).toBe('14 500 so‘m · 3,6\u00a0km');
    expect(fareLine({ ok: false, reason: 'NO_POINT' })).toBe('Narxi manzilingizga qarab chiqadi');
    expect(fareLine({ ok: false, reason: 'NO_ROAD' })).toBe('Narxni kuryer o‘zi aytadi');
    expect(fareLine(null)).toBe('Yo‘l haqini kuryerga berasiz');
    expect(kmText(2_040)).toBe('2\u00a0km');
    expect(kmText(12_300)).toBe('12,3\u00a0km');
    expect(kmText(20_000)).toBe('20\u00a0km');
    expect(knownFare(undefined)).toBeNull();
  });
  it('the reason is shown only while the price is raised; an unknown reason reads as the general one', () => {
    expect(surgeTexts(plain)).toBeNull();
    expect(surgeTexts(null)).toBeNull();
    expect(surgeTexts(fare)!.short).toBe('Ortiqcha yuklama sababli narx baland');
    expect(surgeTexts({ ...fare, reason: 'FUEL' })!.short).toContain('Yoqilg‘i');
    expect(surgeTexts({ ...fare, reason: 'NEW' as never })!.short).toContain('Ortiqcha yuklama');
  });
  it('the way is never on the card', () => {
    expect(moneySplit({ carrier: true, cash: false, foodSom: 94_000, fare })).toEqual({ food: '94 000 so‘m', km: '3,6\u00a0km', wayPrice: '17 500 so‘m', total: '111 500 so‘m', note: 'Taom puli kartaga, kuryer puli o‘ziga beriladi' });
    expect(moneySplit({ carrier: true, cash: true, foodSom: 94_000, fare })!.note).toBe('Hammasini kuryerga naqd berasiz');
    expect(moneySplit({ carrier: true, cash: false, foodSom: 94_000, fare: { ...fare, onCard: true } })).toMatchObject({ total: '111 500 so‘m', note: 'Hammasi bitta to‘lovda, kartaga' });
    expect(moneySplit({ carrier: true, cash: true, foodSom: 94_000, fare: { ...fare, onCard: true } })!.note).toBe('Hammasini kuryerga naqd berasiz');
    expect(moneySplit({ carrier: true, cash: false, foodSom: 94_000, fare: null })).toMatchObject({ wayPrice: null, total: null });
    expect(moneySplit({ carrier: false, cash: true, foodSom: 94_000, fare })).toBeNull();
  });
  it('asks again only when nothing but the price of the way moved', () => {
    expect(fareChange({ seen: plain, foodSom: 94_000, currentTotalSom: 94_000, currentDeliveryFeeSom: 17_500 })).toEqual({ from: 14_500, to: 17_500 });
    expect(fareChange({ seen: plain, foodSom: 94_000, currentTotalSom: 99_000, currentDeliveryFeeSom: 17_500 })).toBeNull();
    expect(fareChange({ seen: plain, foodSom: 94_000, currentTotalSom: 94_000 })).toBeNull();
    expect(fareChange({ seen: plain, foodSom: 94_000, currentDeliveryFeeSom: null })).toBeNull();
    expect(fareChange({ seen: null, foodSom: 94_000, currentDeliveryFeeSom: 17_500 })).toBeNull();
  });
});

describe('what the customer hands over at the door', () => {
  const o = (method: 'CARD' | 'CASH', delivery: OrderView['delivery']) => ({ foodTotalSom: 94_000, delivery, payment: { method } as OrderView['payment'] });
  it('names the sum when it is known', () => {
    expect(doorPay(o('CARD', { feeSom: 17_500, note: 'TAXI_TARIFF', payAtDoor: true }), 0)).toEqual(['Unga 17 500 so‘m berasiz']);
    expect(doorPay(o('CASH', { feeSom: 17_500, note: 'TAXI_TARIFF', payAtDoor: true }), 94_000)).toEqual(['Unga taom uchun 94 000 so‘m, yo‘l uchun 17 500 so‘m berasiz']);
    expect(doorPay(o('CARD', { feeSom: 17_500, note: 'DS_COURIER', payAtDoor: true }), 0)).toEqual(['Unga 17 500 so‘m berasiz']);
  });
  it('a way paid by card asks for nothing, or only for the difference after a changed address', () => {
    const paid = { feeSom: 17_500, note: 'TAXI_TARIFF' as const, payAtDoor: false, onCardSom: 17_500, doorSom: 0 };
    expect(doorPay(o('CARD', paid), 0)).toEqual([]);
    const more = { ...paid, feeSom: 22_000, payAtDoor: true, doorSom: 4_500 };
    expect(doorPay(o('CARD', more), 0)).toEqual(['Unga yana 4 500 so‘m berasiz']);
    expect(addressChangeText({ delivery: more, addressChange: { at: '', oldFeeSom: 17_500 } })).toBe('Yo‘l haqi: 22 000 so‘m (avval 17 500 so‘m). Farqini kuryerga berasiz: 4 500 so‘m');
  });
  it('older orders keep their words; a fee already paid by card is not asked again', () => {
    expect(doorPay(o('CARD', { feeSom: null, note: 'TAXI_TARIFF' }), 0)).toEqual(['Yo‘l haqini o‘ziga berasiz']);
    expect(doorPay(o('CASH', { feeSom: null, note: 'TAXI_TARIFF' }), 94_000)).toEqual(['Taomga 94 000 so‘m naqd berasiz', 'Yo‘l haqi alohida']);
    expect(doorPay(o('CARD', { feeSom: 8_000, note: 'DS_COURIER', payAtDoor: false }), 0)).toEqual([]);
    expect(doorPay(o('CASH', { feeSom: 8_000, note: 'DS_COURIER', payAtDoor: false }), 102_000)).toEqual(['Taomga 102 000 so‘m naqd berasiz']);
  });
});

describe('the courier was called to another place', () => {
  const view = (feeSom: number | null, oldFeeSom: number | null) => ({ delivery: { feeSom, note: 'TAXI_TARIFF' as const }, addressChange: { at: '2026-12-23T10:00:00.000Z', oldFeeSom } });
  it('says the new price, and the old one only when it moved', () => {
    expect(addressChangeText(view(18_500, 10_000))).toBe('Yo‘l haqi: 18 500 so‘m (avval 10 000 so‘m)');
    expect(addressChangeText(view(10_000, 10_000))).toBe('Yo‘l haqi: 10 000 so‘m');
    expect(addressChangeText(view(10_000, null))).toBe('Yo‘l haqi: 10 000 so‘m');
    expect(addressChangeText(view(null, 10_000))).toBeNull();
  });
});
