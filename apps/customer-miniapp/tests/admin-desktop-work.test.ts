import { describe, expect, it } from 'vitest';
import { quickReplies, splitShops, waitingShops } from '../src/admin-desktop/core/chats';
import { toCsv } from '../src/admin-desktop/core/csv';
import { dayKey, dayName, dayOf, fold, nearDay, shiftDay, tookMin } from '../src/admin-desktop/core/format';
import { averages, historyPath } from '../src/admin-desktop/core/history';
import { billOf, createBody, extras, findProducts, indexMenu, issueText, missingOf, payNow, phoneOf, quoteBody, wayNow, waysOf, type AdminQuote, type Form } from '../src/admin-desktop/core/newOrder';
import { Outbox } from '../src/admin-desktop/core/outbox';
import { NoticeBoard } from '../src/admin-desktop/core/problems';
import type { CustomerProfile, MenuProduct, Order, ShopChatRow } from '../src/admin-desktop/core/types';

const dish = (id: string, name: string, priceSom: number, p: Partial<MenuProduct> = {}): MenuProduct => ({ id, name, priceSom, isAvailable: true, weight: null, ...p });
const who: CustomerProfile = { id: 'c1', name: 'Şerzod', phone: '+998901234567', channel: 'APP', cashAllowed: true, blocked: false, delivered: 3, deliveredSom: 1, cancelled: 0, lastRating: null, places: [] };
const form = (p: Partial<Form> = {}): Form => ({ customerId: 'c1', phone: null, restaurantId: 'r1', lines: [{ product: dish('m1', 'Oş', 33000), quantity: 2, weight: null }], custom: [], spot: { text: 'Bozor yonida', lat: 40, lng: 65 }, way: null, pay: null, ...p });
type Good = Extract<AdminQuote, { ok: true }>;
const quote = (p: Partial<Good> = {}): Good => ({
  ok: true, lines: [{ productId: 'm1', name: 'Oş', unitSom: 33000, quantity: 2, subtotalSom: 66000 }, { productId: 'pk', name: 'Idiş', unitSom: 5000, quantity: 1, subtotalSom: 5000, packaging: true }], totalSom: 76000, estimatedPrepMinutes: 20,
  walkingAvailable: false, pickupAvailable: true, pickupPoint: null, nearby: null, courier: { modeEnabled: true, available: true, priceSom: 12000, taxiBackup: true }, fare: { ok: true, som: 12000, baseSom: 12000, surchargeSom: 0, roadM: 2000, reason: null, onCard: true },
  paymentOptions: { card: { state: 'FREE' }, cash: { available: true } }, roadM: 2000, ...p,
} as Good);

describe('new order: what may be chosen', () => {
  it('a DS courier when he can go, never a taxi beside him', () => {
    const q = quote();
    expect(wayNow(q, null)).toBe('COURIER');
    expect(waysOf(q).TAXI.ok).toBe(false);
    expect(wayNow(q, 'PICKUP')).toBe('PICKUP');
    expect(wayNow(q, 'TAXI')).toBe('COURIER'); // the choice is no longer possible
  });
  it('no courier on the line: neither courier nor taxi, the customer may still come', () => {
    const q = quote({ courier: { modeEnabled: true, available: false, reason: 'NO_COURIER', taxiBackup: true } as Good['courier'], fare: { ok: false, reason: 'NO_ROAD' } as Good['fare'] });
    expect([waysOf(q).COURIER.ok, waysOf(q).TAXI.ok, wayNow(q, null)]).toEqual([false, false, 'PICKUP']);
  });
  it('without a point the taxi goes and nobody promises its price', () => {
    const q = quote({ courier: { modeEnabled: true, available: false, reason: 'NO_POINT', taxiBackup: true } as Good['courier'], fare: { ok: false, reason: 'NO_POINT' } as Good['fare'], roadM: null });
    expect(wayNow(q, null)).toBe('TAXI');
    expect(billOf(q, 'TAXI')).toEqual({ food: 66000, extra: 10000, way: null, total: 76000 });
    expect(createBody(form(), q, who, 'k')).not.toHaveProperty('expectedDeliveryFeeSom');
  });
  it('cash is closed for a customer with a warning and for a large sum', () => {
    expect(payNow(quote(), who, null)).toBe('CASH');
    expect(payNow(quote(), { cashAllowed: false }, 'CASH')).toBe('CARD');
    expect(payNow(quote({ paymentOptions: { card: { state: 'NONE' }, cash: { available: false, reason: 'TOO_LARGE' } } as Good['paymentOptions'] }), who, null)).toBeNull();
  });
  it('asks for the first missing thing', () => {
    expect(missingOf(form({ customerId: '' }), null, null)).toBe('Mijozni tanlang');
    expect(missingOf(form(), quote(), { ...who, blocked: true })).toMatch(/bloklangan/);
    expect(missingOf(form(), quote(), { ...who, phone: null })).toMatch(/telefonini/);
    expect(missingOf(form({ phone: '+998901112233' }), quote(), { ...who, phone: null })).toBeNull();
    expect(missingOf(form({ spot: null }), quote(), who)).toBe('Manzilni tanlang');
    expect(missingOf(form({ spot: null, way: 'PICKUP' }), quote(), who)).toBeNull();
    expect(missingOf(form(), null, who)).toBe('Narx hisoblanmoqda'); // never sent with an old price
    expect(missingOf(form(), quote(), who)).toBeNull();
  });
});

describe('new order: what is sent', () => {
  it('the sums that were said to the customer', () => {
    expect(createBody(form(), quote(), who, 'k')).toEqual({ checkoutKey: 'k', customerId: 'c1', restaurantId: 'r1', items: [{ productId: 'm1', quantity: 2 }], custom: [], delivery: 'COURIER', paymentMethod: 'CASH', expectedTotalSom: 76000, address: { text: 'Bozor yonida', lat: 40, lng: 65 }, expectedDeliveryFeeSom: 12000 });
  });
  it('the way on the card only when it is paid by card', () => { expect(createBody(form({ pay: 'CARD' }), quote(), who, 'k')).toMatchObject({ paymentMethod: 'CARD', deliveryFeeOnCard: true }); });
  it('no address and no way price when the customer comes', () => {
    const b = createBody(form({ way: 'PICKUP' }), quote(), who, 'k');
    expect(b).not.toHaveProperty('address'); expect(b).not.toHaveProperty('expectedDeliveryFeeSom');
  });
  it('grams of weighed goods and hand-written lines; nothing to ask without them', () => {
    const f = form({ lines: [{ product: dish('w', 'Kabob', 160000, { weight: { minGrams: 200 } }), quantity: 1, weight: { by: 'GRAMS', value: 700, minGrams: 200, kgSom: 160000 } as unknown as Form['lines'][number]['weight'] }], custom: [{ key: 1, name: 'Gul', priceSom: 50000, quantity: 1 }], spot: { text: 'x', lat: null, lng: null } });
    expect(quoteBody(f)).toEqual({ restaurantId: 'r1', items: [{ productId: 'w', quantity: 1, grams: 700 }], custom: [{ name: 'Gul', priceSom: 50000, quantity: 1 }] });
    expect(quoteBody(form({ lines: [] }))).toBeNull();
  });
  it('phones as people say them', () => { expect([phoneOf('90 123 45 67'), phoneOf('+998 90 123-45-67'), phoneOf('12345')]).toEqual(['+998901234567', '+998901234567', null]); });
  it('names the dish that has run out', () => {
    const bad = { ok: false, issues: [{ kind: 'PRODUCT_UNAVAILABLE', productId: 'm1' }], lines: [], totalSom: 0 } as unknown as AdminQuote;
    expect(issueText(bad, form().lines)).toBe('Oş: hozir sotuvda yöq.');
  });
});

describe('menu search', () => {
  const menu = indexMenu([dish('1', 'Go‘shtli non', 9000), dish('2', 'Non', 4000), dish('3', 'Norin', 28000, { isAvailable: false }), dish('4', 'Choy ko‘k', 3000), dish('5', 'Nonushta', 20000)]);
  it('the name that starts with the word first, what is off last, both alphabets', () => {
    expect(findProducts(menu, 'no').map(p => p.id)).toEqual(['2', '5', '1', '3']);
    expect(findProducts(menu, 'çoy kök').map(p => p.id)).toEqual(['4']);
    expect(findProducts(menu, ' ')).toEqual([]);
  });
  it('offers bread and tea once', () => { expect(extras(menu, new Set(['4'])).map(p => p.id)).toEqual(['2']); });
  it('stays quick with a shop of 3 000 goods', () => {
    const big = indexMenu(Array.from({ length: 3300 }, (_, i) => dish(String(i), `Mahsulot ${i} shokolad`, 1000)));
    const t = performance.now();
    findProducts(big, 'shok 32');
    expect(performance.now() - t).toBeLessThan(60);
  });
});

describe('messages', () => {
  const shop = (id: string, p: Partial<ShopChatRow>): ShopChatRow => ({ id, kind: 'DS', restaurantId: id, restaurantName: id, orderCode: null, lastText: '', lastFrom: 'RESTAURANT', lastAt: '2027-01-01T10:00:00Z', unread: 0, callWaiting: false, ...p });
  it('a failed message is sent again with the same key, the next one waits its turn', async () => {
    const seen: string[] = []; let ok = false, n = 0;
    const box = new Outbox(async (_p, b) => { seen.push((b as { clientKey: string }).clientKey); return ok ? { ok: true, status: 200, data: {} } : { ok: false, status: 0, error: null, detail: null, retryAfterSeconds: null }; }, () => undefined, async () => undefined, () => `k${++n}`);
    await box.send('t1', '/x', 'salom');
    expect(box.of('t1')[0]!.error).toBeTruthy();
    ok = true;
    await box.again('k1');
    expect(seen).toEqual(['k1', 'k1']);
    expect(box.list).toEqual([]);
  });
  it('restaurants that wait stand first; food comments are apart', () => {
    const list = [shop('a', {}), shop('b', { callWaiting: true, lastAt: '2026-12-31T10:00:00Z' }), shop('c', { kind: 'FEEDBACK', unread: 3 })];
    expect(splitShops(list).ours.map(c => c.id)).toEqual(['b', 'a']);
    expect([splitShops(list).food.length, waitingShops(list)]).toEqual([1, 1]);
  });
  it('a ready answer never says delivered', () => {
    const o = { stage: 'IN_PROGRESS', track: [{ key: 'ON_WAY', state: 'CURRENT', label: '', at: null }] } as unknown as Order;
    expect(quickReplies(o)[0]).toMatch(/yo‘lda/);
    expect(quickReplies(null)[0]).toMatch(/^Assalomu/);
  });
  it('a notice about a message leads to the conversation', () => {
    const board = new NoticeBoard([], () => undefined);
    const base = { title: 't', detail: 'd', at: '2027-01-01T10:00:00Z' };
    const list = board.update([], [{ ...base, key: '1', kind: 'TICKET_MESSAGE', orderCode: 'A1', ticketId: 't9' }, { ...base, key: '2', kind: 'RESTAURANT_CALL', orderCode: null, chatId: 'g1' }], Date.parse(base.at));
    expect(list.map(n => n.chat)).toEqual([{ kind: 'TICKET', id: 't9' }, { kind: 'SHOP', id: 'g1' }]);
  });
});

describe('history', () => {
  it('days are those of Tashkent, over the year too', () => {
    expect(dayKey(Date.parse('2026-12-31T19:30:00Z'))).toBe('2027-01-01');
    expect(shiftDay('2027-01-01', -1)).toBe('2026-12-31');
    expect([nearDay('2026-12-31', '2027-01-01'), dayName('2026-12-25', '2027-01-01'), dayName('2025-12-25', '2027-01-01')]).toEqual(['Keça', '25-dekabr', '25-dekabr 2025']);
    expect(dayOf(null)).toBe('');
  });
  it('asks the server for the chosen day and page', () => {
    const q = new URLSearchParams(historyPath({ from: '2027-01-01', to: '2027-01-01', restaurantId: '', stage: 'ALL', delivery: 'TAXI', payment: 'CASH' }, 50).split('?')[1]);
    expect([q.get('from'), q.get('delivery'), q.get('payment'), q.get('offset'), q.has('restaurantId')]).toEqual(['2027-01-01', 'TAXI', 'CASH', '50', false]);
  });
  it('an order that was not delivered has no time to the door', () => {
    expect(tookMin('2027-01-01T10:00:00Z', null)).toBeNull();
    const o = (d: string | null, rating: number | null): Order => ({ createdAt: '2027-01-01T10:00:00Z', rating, delivery: { deliveredAt: d } } as unknown as Order);
    expect(averages([o('2027-01-01T10:20:00Z', 5), o('2027-01-01T10:40:00Z', 4), o(null, null)])).toEqual({ minutes: 30, stars: 4.5 });
  });
  it('the table opens in Excel by columns and runs no formula', () => {
    expect(toCsv([['a;b', '=1+1', null, 5], ['"x"', '-2', 'Şirin', 0]])).toBe('\uFEFF"a;b";\'=1+1;;5\r\n"""x""";\'-2;Şirin;0\r\n');
  });
  it('one spelling', () => { expect(fold('Go‘sht')).toBe(fold('Göşt')); });
});
