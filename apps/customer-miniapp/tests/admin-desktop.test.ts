import { describe, expect, it } from 'vitest';
import { actBody, ADDRESS, buttonsOf, EMPTY_DRAFT, missingOf } from '../src/admin-desktop/core/actions';
import { Api } from '../src/admin-desktop/core/api';
import { failText } from '../src/admin-desktop/core/errors';
import { figure, fold, num, phoneText, stamp, waitClock } from '../src/admin-desktop/core/format';
import { windowsHost, type Host, type HostEvent } from '../src/admin-desktop/core/host';
import { mergeProblems, NoticeBoard, NOTICE_MS, splitOrders } from '../src/admin-desktop/core/problems';
import { errorBytes, qrMatrix } from '../src/admin-desktop/core/qr';
import { arcTo, roadOf } from '../src/admin-desktop/core/road';
import { askServer, findOrders, findRestaurants } from '../src/admin-desktop/core/search';
import { Store } from '../src/admin-desktop/core/store';
import type { NewsItem, Order, Problem, RestaurantRow, TrackKey } from '../src/admin-desktop/core/types';

const NOW = Date.parse('2026-12-31T15:00:00Z');
const ago = (min: number): string => new Date(NOW - min * 60_000).toISOString();
const order = (p: Partial<Order> = {}, steps: Array<[TrackKey, number | null, 'DONE' | 'CURRENT' | 'FUTURE' | 'CANCELLED']> = [['PLACED', 20, 'DONE'], ['ACCEPTED', 12, 'CURRENT'], ['READY', null, 'FUTURE']]): Order => ({
  code: 'A1B2C', createdAt: ago(20), status: 'PREPARING', stage: 'IN_PROGRESS', restaurantId: 'r1', restaurantName: 'Şirin', restaurantPhone: null, restaurantPhone2: null, totalSom: 50000, shortage: null, paid: true, accepted: true,
  track: steps.map(([key, min, state]) => ({ key, label: key, at: min === null ? null : ago(min), state })), closeReason: null, openTicketId: null, paymentMethod: 'CASH', items: [],
  customer: { name: 'Nodira', phone: '+998901234567', telegramUserId: null, channel: 'APP', earlierOrders: 0 },
  delivery: { mode: 'COURIER', address: '', lat: null, lng: null, taxiCompany: null, courierName: null, confirmedBy: null, deliveredAt: null, customerReceivedAt: null, roadM: null, canChangeAddress: false },
  adminActions: [], rating: null, tickets: 0, steps: [], ...p,
});
const problem = (p: Partial<Problem>): Problem => ({ key: 'READY_NO_TAXI:1', kind: 'READY_NO_TAXI', severity: 'HIGH', title: 't', detail: 'd', restaurant: null, orderCode: 'A1B2C', since: null, ageSeconds: 60, acked: false, snoozeUntil: null, alarm: true, notify: false, resolvable: true, ...p });
const news = (key: string): NewsItem => ({ key, kind: 'NEW_ORDER', title: key, detail: '', orderCode: 'A1B2C', at: ago(0) });

describe('texts', () => {
  it('writes sums, times and phones as on the phone', () => {
    expect(num(1234567)).toBe('1\u00a0234\u00a0567');
    expect(figure(130 * 60)).toEqual(['2:10', 'soat']);
    expect(figure(null)).toEqual(['', '']);
    expect(waitClock(384)).toBe('6:24');
    expect(phoneText('998901234567')).toBe('+998 90 123 45 67');
    expect(phoneText('+7 900 1')).toBe('+7 900 1');
    expect(stamp('2026-12-31T20:30:00Z', NOW)).toBe('01.01 01:30'); // Tashkent, not the clock of the computer
  });
  it('reads both alphabets as one', () => { expect(fold('Şirin Çöl')).toBe(fold('shirin cho‘l')); });
});

describe('road of an order', () => {
  it('never guesses a time that is not known', () => {
    const r = roadOf(order({}, [['PLACED', 20, 'DONE'], ['READY', null, 'CURRENT']]), null, null, NOW)!;
    expect([r.figure, r.title]).toEqual(['', 'Kuryer kutilmoqda']);
  });
  it('shows the open problem with the age of the server', () => {
    const r = roadOf(order(), 'READY_NO_TAXI', 365, NOW)!;
    expect(r).toMatchObject({ look: 'URGENT', figure: '6:05', title: 'Kuryer kutilmoqda' });
    expect(roadOf(order({ delivery: { ...order().delivery, mode: 'TAXI' } }), 'READY_NO_TAXI', 365, NOW)!.title).toBe('Taksi kutilmoqda');
  });
  it('a silent restaurant app does not hide where the order is', () => { expect(roadOf(order(), 'RESTAURANT_OFFLINE', 600, NOW)).toMatchObject({ look: 'RUNNING', title: 'Tayyorlanmoqda' }); });
  it('on the way is not delivered', () => { expect(roadOf(order({}, [['PLACED', 20, 'DONE'], ['ON_WAY', 5, 'CURRENT'], ['DONE', null, 'FUTURE']]), null, null, NOW)).toMatchObject({ look: 'RUNNING', title: 'Kuryer yölda' }); });
  it('the arc ends at the customer', () => { expect(arcTo(1)).toMatchObject({ x: 322, y: 76 }); });
});

describe('problems', () => {
  it('stand on their order, and one without an order on the screen is not lost', () => {
    const m = mergeProblems([order({ accepted: false })], [problem({}), problem({ key: 'NOT_DELIVERED:9', kind: 'NOT_DELIVERED', orderCode: 'ZZZZZ' }), problem({ key: 'MONEY_REVIEW:1', kind: 'MONEY_REVIEW', orderCode: null }),
      problem({ key: 'RESTAURANT_OFFLINE:r1', kind: 'RESTAURANT_OFFLINE', orderCode: null, restaurant: { id: 'r1', name: 'Şirin', phone: null } })]);
    expect(m.byOrder.get('A1B2C')!.map(p => p.kind)).toEqual(['READY_NO_TAXI', 'RESTAURANT_OFFLINE']);
    expect(m.rest.map(p => p.kind)).toEqual(['NOT_DELIVERED', 'MONEY_REVIEW']);
  });
  it('an order is urgent until "Kördim", the longest waiting one stands first', () => {
    const at = (min: number): Order['track'] => [{ key: 'ACCEPTED', label: '', at: ago(min), state: 'CURRENT' }];
    const a = order(), b = order({ code: 'OLD11', createdAt: ago(40), track: at(30) }), c = order({ code: 'OLD22', createdAt: ago(50), track: at(10) });
    const s = splitOrders([a, b, c], mergeProblems([a, b, c], [problem({}), problem({ key: 'x', orderCode: 'OLD11', acked: true })]));
    expect(s.urgent.map(o => o.code)).toEqual(['A1B2C']);
    expect(s.running.map(o => o.code)).toEqual(['OLD11', 'OLD22']);
  });
});

describe('side notifications', () => {
  it('the first sign-in is not flooded with old news, an open alarm still appears', () => {
    const kept: string[][] = [];
    const b = new NoticeBoard(null, k => kept.push(k));
    expect(b.update([problem({}), problem({ key: 'CARD:1', alarm: false, notify: true })], [news('n1')], NOW).map(n => n.key)).toEqual(['READY_NO_TAXI:1']);
    expect(kept).toEqual([['n1']]);
    expect(b.update([problem({})], [news('n1'), news('n2')], NOW).map(n => n.key)).toEqual(['READY_NO_TAXI:1', 'n2']);
  });
  it('an ordinary one leaves by itself, a red one stays until it is pressed or solved', () => {
    const b = new NoticeBoard([], () => undefined);
    b.update([problem({})], [news('n1')], NOW);
    expect(b.current(NOW + NOTICE_MS + 1).map(n => n.key)).toEqual(['READY_NO_TAXI:1']);
    expect(b.update([], [news('n1')], NOW + 20_000)).toEqual([]);
  });
  it('is shown once, and again after "Kördim" has run out', () => {
    const b = new NoticeBoard([], () => undefined);
    b.update([problem({})], [], NOW);
    b.dismiss('READY_NO_TAXI:1');
    expect(b.update([problem({})], [], NOW)).toEqual([]);
    b.update([problem({ alarm: false, acked: true })], [], NOW);
    expect(b.update([problem({})], [], NOW)).toHaveLength(1);
  });
  it('a wave of news never pushes the red ones out', () => {
    const b = new NoticeBoard([], () => undefined);
    const list = b.update([problem({})], [1, 2, 3, 4, 5, 6].map(i => news(`n${i}`)), NOW);
    expect(list).toHaveLength(4);
    expect(list[0]!.red).toBe(true);
  });
});

describe('Boşqariş', () => {
  it('offers only what the server allows, and never an unknown code', () => {
    const o = order({ adminActions: ['BACK_TO_PREPARING', 'SOMETHING_NEW', 'SWITCH_TO_TAXI', 'ASSIGN_COURIER'], delivery: { ...order().delivery, canChangeAddress: true } });
    expect(buttonsOf(o, 'READY_NO_TAXI')).toEqual(['ASSIGN_COURIER', 'SWITCH_TO_TAXI', ADDRESS, 'BACK_TO_PREPARING']);
    expect(buttonsOf(order({ adminActions: ['REJECT', 'ACCEPT'] }), null)).toEqual(['ACCEPT', 'REJECT']);
  });
  it('always asks why, and for the courier or company', () => {
    const o = order();
    expect(missingOf('MARK_READY', o, EMPTY_DRAFT)).not.toBeNull();
    expect(missingOf('MARK_READY', o, { ...EMPTY_DRAFT, reason: 'OTHER' })).toBeNull();
    expect(missingOf('ASSIGN_COURIER', o, { ...EMPTY_DRAFT, reason: 'OTHER' })).toMatch(/Kuryer/);
    expect(missingOf('REJECT', o, { ...EMPTY_DRAFT, reason: 'OTHER' })).toMatch(/sabab/);
    const taxi = order({ delivery: { ...o.delivery, mode: 'TAXI' } });
    expect(missingOf('ASSIGN_COURIER', taxi, { ...EMPTY_DRAFT, reason: 'OTHER', courierId: 'k', fee: '600000' })).toMatch(/500 000/);
  });
  it('sends the status that is on the screen, so somebody faster is noticed', () => {
    expect(actBody('MARK_READY', order(), { ...EMPTY_DRAFT, reason: 'PHONE_CONFIRMED', courierId: 'k', fee: '5000' })).toEqual({ action: 'MARK_READY', expectedStatus: 'PREPARING', reason: 'PHONE_CONFIRMED' });
    const taxi = order({ delivery: { ...order().delivery, mode: 'TAXI' } });
    expect(actBody('ASSIGN_COURIER', taxi, { ...EMPTY_DRAFT, reason: 'OTHER', courierId: 'k', fee: '12000' })).toMatchObject({ courierId: 'k', deliveryFeeSom: 12000 });
  });
});

/** Reads a finished code the way a camera does: unmasks, walks the columns, checks the error bytes. */
function readQr(m: boolean[][]): string {
  const n = m.length, data = n === 21 ? 19 : 34, ec = n === 21 ? 7 : 10;
  const fixed = (y: number, x: number): boolean => (y < 9 && x < 9) || (y < 9 && x >= n - 8) || (y >= n - 8 && x < 9) || y === 6 || x === 6 || (n === 25 && y >= 16 && y <= 20 && x >= 16 && x <= 20);
  let bits = '', up = true;
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let i = 0; i < n; i++) for (const x of [right, right - 1]) { const y = up ? n - 1 - i : i; if (!fixed(y, x)) bits += m[y]![x] !== ((y + x) % 2 === 0) ? '1' : '0'; }
    up = !up;
  }
  const bytes = (bits.match(/.{8}/g) ?? []).map(b => parseInt(b, 2)).slice(0, data + ec);
  expect(errorBytes(bytes.slice(0, data), ec)).toEqual(bytes.slice(data));
  const all = bytes.slice(0, data).map(b => b.toString(2).padStart(8, '0')).join('');
  expect(all.slice(0, 4)).toBe('0100');
  const len = parseInt(all.slice(4, 12), 2);
  return String.fromCharCode(...Array.from({ length: len }, (_, i) => parseInt(all.slice(12 + i * 8, 20 + i * 8), 2)));
}
describe('QR code', () => {
  it('holds exactly the number, short and long', () => {
    for (const t of ['tel:+998901234567', 'tel:+123456789012345', 'tel:901234567']) expect(readQr(qrMatrix(t)!)).toBe(t);
    expect(qrMatrix('tel:+998901234567')).toHaveLength(21);
    expect(qrMatrix('x'.repeat(33))).toBeNull();
  });
});

describe('quick search', () => {
  it('finds by code, phone, name and restaurant in either alphabet', () => {
    const list = [order(), order({ code: 'ZZ9ZZ', restaurantName: 'Turon', customer: { ...order().customer, name: 'Çaros', phone: '+998911112233' } })];
    expect(findOrders(list, '#a1b').map(o => o.code)).toEqual(['A1B2C']);
    expect(findOrders(list, '111 22 33').map(o => o.code)).toEqual(['ZZ9ZZ']);
    expect(findOrders(list, 'charos').map(o => o.code)).toEqual(['ZZ9ZZ']);
    expect(findOrders([...list, ...list], 'shirin').map(o => o.code)).toEqual(['A1B2C']);
  });
  it('restaurants by any word of the name, and the server only when it can answer', () => {
    const r = (name: string, isActive = true): RestaurantRow => ({ id: name, name, isActive, isPaused: false, phone: null, phone2: null, address: null, pausedUntil: null, pauseReason: null });
    expect(findRestaurants([r('Bobosher osh'), r('Osh markazi'), r('Eski osh', false)], 'oş').map(x => x.name)).toEqual(['Bobosher osh', 'Osh markazi']);
    expect([askServer('9012'), askServer('90 123'), askServer('a'), askServer('al')]).toEqual([false, true, false, true]);
  });
});

describe('server door', () => {
  const fake = (reply: (path: string) => { status: number; body: unknown }): Host & { fire(e: HostEvent): void; signOuts: number } => {
    let on: (e: HostEvent) => void = () => undefined;
    return { signOuts: 0, fire: e => on(e), api: async (_m, path) => reply(path), upload: async () => ({ status: 200, body: {} }), picture: async () => null, info: async () => ({ signedIn: true, version: '1', autostart: false, seenNews: [] }), window: () => undefined, notices: () => undefined, copy: () => undefined, save: async () => 'saved' as const,
      autostart: async v => v, rememberNews: () => undefined, signOutLocal() { this.signOuts++; }, listen: fn => { on = fn; return () => undefined; } };
  };
  it('a wrong code is not a lost session, 401 elsewhere is', async () => {
    let out = 0;
    const api = new Api(fake(() => ({ status: 401, body: { error: 'X' } })), () => { out++; });
    await api.post('/auth/verify', {});
    expect(out).toBe(0);
    await api.get('/today');
    expect(out).toBe(1);
  });
  it('explains a refusal', () => {
    expect(failText({ status: 409, error: 'STALE', detail: null, retryAfterSeconds: null })).toMatch(/kimdir sizdan oldin/);
    expect(failText({ status: 0, error: null, detail: null, retryAfterSeconds: null })).toMatch(/Internet/);
    expect(failText({ status: 429, error: 'TOO_MANY_ATTEMPTS', detail: null, retryAfterSeconds: 61 })).toMatch(/2 daqiqa/);
  });
  it('a session that ended closes the screen once and keeps nothing on it', async () => {
    let status = 200;
    const host = fake(path => (status === 200 ? { status, body: path.includes('today') ? { list: [], active: [order()] } : path.includes('attention') ? { items: [], news: [] } : { restaurants: [], couriers: [] } } : { status, body: {} }));
    const s = new Store(host);
    await s.start();
    expect(s.state.today!.active).toHaveLength(1);
    status = 401;
    await s.refresh();
    expect(s.state).toMatchObject({ phase: 'login', today: null });
    expect(host.signOuts).toBe(1);
  });
  it('says "aloqa yöq" after three silent answers and takes it back', async () => {
    let status = 0;
    const s = new Store(fake(path => ({ status, body: path.includes('today') ? { list: [], active: [] } : { items: [], news: [], restaurants: [], couriers: [] } })));
    await s.start(); await s.refresh();
    expect(s.state.offline).toBe(false);
    await s.refresh();
    expect(s.state.offline).toBe(true);
    status = 200; await s.refresh();
    expect(s.state.offline).toBe(false);
  });
  it('answers of Windows find their question', async () => {
    let send: (e: { data: unknown }) => void = () => undefined;
    const asked: Array<{ id: number; kind: string }> = [];
    const h = windowsHost({ postMessage: m => asked.push(m as { id: number; kind: string }), addEventListener: (_t, fn) => { send = fn; } });
    const a = h.api('GET', '/api/v1/admin/today'), b = h.info();
    send({ data: { id: asked[1]!.id, result: 'info' } });
    send({ data: { id: asked[0]!.id, result: { status: 200, body: 1 } } });
    expect(await a).toEqual({ status: 200, body: 1 });
    expect(await b).toBe('info');
  });
});
