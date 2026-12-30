import { describe, expect, it } from 'vitest';
import { LANGS, textOf, translate } from '../src/i18n';
import { RU } from '../src/i18n/ru';
import { SHOP_TEXT } from '../src/i18n/shop';
import { cartReducer, emptyCart, loadCart } from '../src/lib/cart';
import { closeReasonText, STAGE_LABEL } from '../src/lib/order';
import { describeCheckoutError } from '../src/lib/checkoutErrors';
import { ApiError } from '../src/lib/api';

/** Texts of the screens that are not about one place, or that only a restaurant has (table reservations). */
const GENERAL = /bron|Joy band|stol|Taom, restoran yoki|Taom va mahsulotlar|Restoran va do‘konlar|Mazasi, sovuq|Telefon aytadi|Taom puli kartaga|arzonlash|^Restoran buyurtmani tayyorladi\. Kuryer|^Taom haqida$/i;

describe('a shop is called a shop (owner 2026-12-30)', () => {
  it('exchanges the words with the right endings', () => {
    expect(translate('uz', 'Restoranga qo‘ng‘iroq', undefined, 'SHOP')).toBe('Do‘konga qo‘ng‘iroq');
    expect(translate('uz', '{name} restorani', { name: 'Tinchlik' }, 'SHOP')).toBe('Tinchlik do‘koni');
    expect(translate('uz-Cyrl', 'Restoran hozir yopiq', undefined, 'SHOP')).toBe('Дўкон ҳозир ёпиқ');
    expect(translate('ru', 'Restoranga qo‘ng‘iroq', undefined, 'SHOP')).toBe('Позвонить в магазин');
    expect(translate('uz', '{n} ta taom', { n: 5 }, 'SHOP')).toBe('5 ta mahsulot');
    expect(translate('ru', '{n} ta taom', { n: 5 }, 'SHOP')).toBe('Товаров: 5');
  });
  it('never changes the name of a place', () => {
    expect(translate('uz', '{name} restorani', { name: 'Restoran Taom' }, 'SHOP')).toBe('Restoran Taom do‘koni');
  });
  it('a restaurant (or an older backend) reads as before', () => {
    for (const kind of ['RESTAURANT', undefined, null] as const) expect(textOf(kind)('Restoran hozir yopiq')).toBe(textOf('RESTAURANT')('Restoran hozir yopiq'));
    expect(translate('uz', 'Taom tayyor', undefined, 'RESTAURANT')).toBe('Taom tayyor');
  });
  it('no text of a shop speaks of a restaurant, a dish or cooking, in any language', () => {
    const bad: string[] = [];
    for (const key of Object.keys(RU)) {
      if (GENERAL.test(key)) continue;
      for (const { code } of LANGS) {
        const s = translate(code, key, undefined, 'SHOP');
        if (/restoran|taom|oshxona|ресторан|таом|ошхона|блюд|кухн|(^|[^а-яё])ед[аыуе]([^а-яё]|$)|готови(ть|тся|л)/i.test(s)) bad.push(`${code}: ${s}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('writes out only texts that exist, with the same placeholders', () => {
    const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const [key, x] of Object.entries(SHOP_TEXT)) {
      expect([key, key in RU]).toEqual([key, true]);
      for (const s of [x.uz, x.ru]) if (s) expect([key, slots(s)]).toEqual([key, slots(key)]);
    }
  });
  it('the order, the errors and the basket carry the kind', () => {
    expect(textOf('SHOP')(STAGE_LABEL.READY)).toBe('Buyurtma tayyor');
    expect(closeReasonText({ stage: 'CANCELLED', closeReason: 'PRICE_CHANGED', restaurantKind: 'SHOP' })).toBe('Do‘kon buyurtmani bekor qildi: mahsulot narxi o‘zgargan.');
    expect(closeReasonText({ stage: 'CANCELLED', closeReason: 'PRICE_CHANGED' })).toBe('Restoran buyurtmani bekor qildi: taom narxi o‘zgargan.');
    expect(describeCheckoutError(new ApiError(409, 'RESTORAN_TOLOV_QABUL_QILMAYDI'), 'SHOP').message).toMatch(/^Do‘kon hozircha/);
    const product = { id: 'p', name: 'Non', priceSom: 5000 };
    const shop = cartReducer(emptyCart(), { type: 'add', restaurantId: 't', restaurantName: 'Tinchlik', restaurantKind: 'SHOP', product });
    expect(loadCart({ getItem: () => JSON.stringify(shop) }).restaurantKind).toBe('SHOP');
    expect(cartReducer(shop, { type: 'add', restaurantId: 'r', restaurantName: 'Turon', product }).restaurantKind).toBeUndefined();
  });
});
