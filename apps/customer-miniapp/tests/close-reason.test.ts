import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../src/i18n';
import { closeReasonText } from '../src/lib/order';

afterEach(() => setLang('uz'));

describe('why the restaurant closed the order', () => {
  it('says who closed it and why, in the chosen language', () => {
    expect(closeReasonText({ stage: 'CANCELLED', closeReason: 'OUT_OF_STOCK' })).toBe('Restoran buyurtmani bekor qildi: mahsulot tugagan.');
    expect(closeReasonText({ stage: 'CANCELLED', closeReason: 'OTHER' })).toBe('Restoran buyurtmani bekor qildi.');
    setLang('ru');
    expect(closeReasonText({ stage: 'CANCELLED', closeReason: 'OUT_OF_STOCK' })).toBe('Ресторан отменил заказ: продукт закончился.');
  });
  it('says nothing for a customer cancellation, an older backend, an unknown code or a running order', () => {
    expect(closeReasonText({ stage: 'CANCELLED', closeReason: null })).toBeNull();
    expect(closeReasonText({ stage: 'CANCELLED' })).toBeNull();
    expect(closeReasonText({ stage: 'CANCELLED', closeReason: 'NEW_CODE' as never })).toBeNull();
    expect(closeReasonText({ stage: 'PREPARING', closeReason: 'OUT_OF_STOCK' })).toBeNull();
  });
});
