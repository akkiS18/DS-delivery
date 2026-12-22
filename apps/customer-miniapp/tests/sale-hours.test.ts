import { describe, expect, it } from 'vitest';
import { cartSaleText, fromText, menuStartsAt, onSaleFirst, saleBadge } from '../src/lib/saleHours';
import type { Product } from '../src/lib/types';

const today = { dayOffset: 0, dayOfWeek: 1, time: '11:00' };
const tomorrow = { dayOffset: 1, dayOfWeek: 2, time: '09:00' };
const friday = { dayOffset: 4, dayOfWeek: 5, time: '11:00' };
const dish = (id: string, over: Partial<Product> = {}): Product => ({ id, name: id, description: null, priceSom: 1000, isAvailable: true, categoryId: null, imageUrl: null, ...over });

describe('what a dish outside its hours says', () => {
  it('names the start: today, tomorrow or a weekday', () => {
    expect(fromText(today)).toBe('11:00 dan');
    expect(fromText(tomorrow)).toBe('Ertaga 09:00 dan');
    expect(fromText(friday)).toBe('Juma 11:00 dan');
  });
  it('not started / over / switched off / older backend', () => {
    expect(saleBadge({ isAvailable: true })).toBeNull();
    expect(saleBadge({ isAvailable: false, saleNote: 'LATER', saleNext: today })).toEqual({ text: '11:00 dan', later: true });
    expect(saleBadge({ isAvailable: false, saleNote: 'SOLD_OUT', saleNext: tomorrow })).toEqual({ text: 'Tugab qoldi', later: false });
    expect(saleBadge({ isAvailable: false, saleNote: 'OFF', saleNext: null })).toEqual({ text: 'Mavjud emas', later: false });
    expect(saleBadge({ isAvailable: false })).toEqual({ text: 'Mavjud emas', later: false });
    expect(saleBadge({ isAvailable: false, saleNote: 'LATER', saleNext: null })).toEqual({ text: 'Mavjud emas', later: false });
  });
  it('the cart explains why the dish must go', () => {
    expect(cartSaleText({ saleNote: 'SOLD_OUT' })).toBe('Tugab qoldi — olib tashlang.');
    expect(cartSaleText({ saleNote: 'LATER', saleNext: today })).toBe('11:00 dan sotiladi — hozircha olib tashlang.');
    expect(cartSaleText({})).toBe('Bu mahsulot mavjud emas — olib tashlang.');
  });
});

describe('the menu', () => {
  it('puts dishes on sale first and keeps the order otherwise', () => {
    expect(onSaleFirst([dish('a', { isAvailable: false }), dish('b'), dish('c', { isAvailable: false }), dish('d')]).map(p => p.id)).toEqual(['b', 'd', 'a', 'c']);
  });
  it('says when food starts only while nothing can be ordered', () => {
    const osh = dish('osh', { isAvailable: false, saleNote: 'LATER', saleNext: today });
    const gumma = dish('gumma', { isAvailable: false, saleNote: 'SOLD_OUT', saleNext: tomorrow });
    expect(menuStartsAt([gumma, osh])).toEqual(today);
    expect(menuStartsAt([gumma, osh, dish('choy')])).toBeNull();
    expect(menuStartsAt([dish('x', { isAvailable: false, saleNote: 'OFF', saleNext: null })])).toBeNull();
    expect(menuStartsAt([])).toBeNull();
  });
});
