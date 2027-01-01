import type { Reply } from './core/host';
import { dayKey, shiftDay } from './core/format';
import type { AccountLine, CardFull, Candidate, Paid, PayoutDay, PayoutRow, RefundFull, Review, Stale, Statement } from './core/money';
import type { Report } from './core/report';

/** Invented money for the "Pul" and "Hisobot" pages (see demo.ts). Never part of a build. */
const T0 = Date.now();
const ago = (min: number): string => new Date(T0 - min * 60_000).toISOString();
const ok = (body: unknown): Reply => ({ status: 200, body });
const no = (status: number, error: string, more: object = {}): Reply => ({ status, body: { error, ...more } });
const Q = new URLSearchParams(location.search), LONG = Q.get('long') === '1', EMPTY = Q.get('empty') === '1', MUTE = Q.get('mute') === '1';
const today = dayKey();
const L = (t: string): string => (LONG ? `${t} oilaviy restorani va tortlar uyi` : t);
/** The same numbers on every reload. */
const rnd = (i: number): number => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); };

const SHOPS: Array<[string, string, string | null, boolean]> = [['turon', 'Turon', '9860010112345678', true], ['bobosher', 'Boboşer', '9860010187654321', true], ['sifat', 'Sifat Food', null, true], ['temurbek', 'Temurbek', '5614680012345678', true], ['tengsiz', 'Tengsiz Food', '9860010155556666', false], ['shirin', 'Şirin', null, false]];
const phoneOf = (i: number): string => `+99890000210${i}`;
interface Day { key: string; id: string; orders: Array<[string, number, number, boolean]>; refund: number; paid: Paid | null }
const days: Day[] = [];
for (let d = 0; d < 40; d++) SHOPS.forEach(([id, , , pool], i) => {
  if (!pool || rnd(d * 7 + i) < 0.25) return;
  const n = 1 + Math.floor(rnd(d * 11 + i) * 6);
  const orders = Array.from({ length: n }, (_, j): [string, number, number, boolean] => [`${'KMTRJQ'[i]}${(d % 9) + 1}${'ABCDEFG'[j]}${(j * 3 + d) % 9}${'XYZWVU'[i]}`, 45_000 + Math.round(rnd(d + i * 3 + j) * 40) * 5000, 5000, d === 0 && j === 0]);
  const sum = orders.reduce((s, o) => s + o[1] - o[2], 0);
  const wait = d === 0 || (d === 1 && i < 3) || (d === 2 && i === 0);
  days.push({ key: shiftDay(today, -d), id, orders, refund: d === 3 && i === 1 ? 30_000 : 0, paid: wait ? null : { amountSom: sum - (d === 5 && i === 0 ? 5000 : 0), at: ago(d * 1440 - 200), byName: d % 3 ? 'Sulton' : 'Dilmurod' } });
});
const cardsOf = new Map(SHOPS.map(s => [s[0], s[2]]));
const sums = (d: Day): Pick<PayoutRow, 'collectedSom' | 'commissionSom' | 'refundsSom' | 'payableSom'> => { const c = d.orders.reduce((s, o) => s + o[1], 0), m = d.orders.reduce((s, o) => s + o[2], 0); return { collectedSom: c, commissionSom: m, refundsSom: d.refund, payableSom: c - m - d.refund }; };
const contact = (id: string): Pick<PayoutRow, 'name' | 'phone' | 'cardsLast4' | 'payoutCard'> => { const i = SHOPS.findIndex(s => s[0] === id); return { name: L(SHOPS[i]![1]), phone: phoneOf(i), cardsLast4: id === 'sifat' ? ['4417'] : [], payoutCard: cardsOf.get(id) ?? null }; };
const rowOf = (d: Day): PayoutRow => ({ restaurantId: d.id, ...contact(d.id), orders: d.orders.length, ...sums(d), withOpenTicket: d.orders.filter(o => o[3]).length, paid: d.paid });

const person = (code: string, shop: string, min: number, items: string, later: string | null): Candidate => ({ orderId: `o-${code}`, orderCode: code, restaurantName: L(shop), createdAt: ago(min), items, address: 'Oq oltin köçasi, 30-uy', laterOrderCode: later });
let reviews: Review[] = [
  { id: 'r1', cardLast4: '8167', amountSom: 140_000, occurredAt: ago(22), reason: null, reasonText: 'Şu summaga aniq mos buyurtma topilmadi: 500 söm köp kelgan.', source: 'HUMO_TG', restaurantName: null, candidates: [person('Z3VG5', 'Turon', 40, 'Oş x2, Açiçuq x1, Non x2', null), person('N7TB2', 'Boboşer', 55, 'Oş x3', 'P2QW8')] },
  { id: 'x1', cardLast4: '8167', amountSom: 63_500, occurredAt: ago(190), reason: null, reasonText: 'Buyurtma topilmadi: kutilayotgan tölovlar orasida bunday summa yöq.', source: 'HUMO_TG', restaurantName: null, candidates: [] },
];
let stale: Stale[] = [{ orderCode: 'Q6T5N', restaurantName: L('Şirin'), restaurantPhone: phoneOf(5), amountSom: 148_000, matchedAt: ago(12) }];
const refund = (id: string, code: string, shop: string, status: string, som: number, who: string | null, min: number, p: Partial<RefundFull> = {}): RefundFull => ({
  id, number: 20 + Number(id.slice(1)), orderCode: code, restaurantName: L(shop), status, kind: 'RESTAURANT', reason: 'Taom tugab qolgan', paidSom: som, approvedSom: status === 'REQUESTED' ? null : som, requestedAt: ago(min), lastAt: ago(min - 5), canConfirm: status === 'SENT', byPlatform: true,
  canSend: status === 'APPROVED' || status === 'DISPUTED', restaurantPhone: phoneOf(0), customerName: who && L(who), customerPhone: '+998900002302', decidedAt: ago(min - 5), sentAt: null, confirmedAt: null, rejectReason: null, confirmNote: null, confirmedByType: null, openTicketId: id === 'f1' ? 't1' : null,
  events: [{ at: ago(min), actor: 'CUSTOMER', action: 'REQUESTED' }, ...(status === 'REQUESTED' ? [] : [{ at: ago(min - 5), actor: 'STAFF', action: 'APPROVED' }]), ...(['SENT', 'DISPUTED', 'CONFIRMED'].includes(status) ? [{ at: ago(min - 30), actor: 'ADMIN', action: 'SENT' }] : []), ...(status === 'DISPUTED' ? [{ at: ago(20), actor: 'CUSTOMER', action: 'DISPUTED' }] : []), ...(status === 'CONFIRMED' ? [{ at: ago(min - 60), actor: 'CUSTOMER', action: 'CONFIRMED' }] : [])], ...p,
});
const refunds: RefundFull[] = [refund('f1', 'J3M6T', 'Turon', 'APPROVED', 84_000, 'Botir', 70), refund('f2', 'D8K4R', 'Sifat Food', 'DISPUTED', 46_000, 'Laylo', 1500, { byPlatform: false }), refund('f3', 'W2PC7', 'Boboşer', 'SENT', 33_000, 'Sardor', 300), refund('f4', 'H5NL9', 'Temurbek', 'REQUESTED', 120_000, null, 25), refund('f5', 'B9XR4', 'Turon', 'CONFIRMED', 55_000, 'Kamola', 4000)];
const statements: Statement[] = [['tengsiz', 'Tengsiz Food', 19, 95_000, 2, 6, 4], ['shirin', 'Şirin', 7, 35_000, 0, 3, 5], ['asl', 'Asl Market', 0, 0, 0, 4, 6]].map(x => ({ restaurantId: x[0] as string, name: L(x[1] as string), phone: phoneOf(x[6] as number), due: { count: x[2] as number, amountSom: x[3] as number }, held: { count: x[4] as number, amountSom: (x[4] as number) * 5000 }, current: { count: x[5] as number, amountSom: (x[5] as number) * 5000 } }));
const cards: Array<CardFull & { platform: boolean; restaurantName: string; turnover: number }> = [
  { id: 'c1', last4: '4417', status: 'PENDING', holderName: 'SARDOR T', createdAt: ago(90), number: '9860010144174417', restaurant: { name: 'Sifat Food', phone: phoneOf(2) }, platform: false, restaurantName: L('Sifat Food'), turnover: 0 },
  { id: 'c2', last4: '7720', status: 'ACTIVE', holderName: 'S. R.', createdAt: ago(90000), number: null, restaurant: null, platform: true, restaurantName: '', turnover: 31_400_000 },
  { id: 'c3', last4: '1093', status: 'ACTIVE', holderName: 'D. K.', createdAt: ago(80000), number: null, restaurant: null, platform: true, restaurantName: '', turnover: 21_900_000 },
  { id: 'c4', last4: '8167', status: 'DISABLED', holderName: null, createdAt: ago(99000), number: null, restaurant: null, platform: true, restaurantName: '', turnover: 0 },
  { id: 'c5', last4: '6666', status: 'ACTIVE', holderName: 'T', createdAt: ago(99000), number: null, restaurant: { name: 'Tengsiz Food', phone: phoneOf(4) }, platform: false, restaurantName: L('Tengsiz Food'), turnover: 0 },
];
const collect = new Map(SHOPS.map(s => [s[0], s[3]]));
const line = (id: string, min: number, kind: string, amountSom: number, orderCode: string | null = null, cardSom = 0, dsShareSom = 0): AccountLine => ({ id, at: ago(min), orderCode, kind, amountSom, cardSom, dsShareSom });
const couriers = [
  { id: 'k1', name: 'Jasur', phone: '+998900002401', isActive: true, earned: 64_000, balance: -38_000, lines: [line('l1', 40, 'CASH', -2400, 'K7M2P', 0, 2400), line('l2', 120, 'CARD', 9600, 'Q6T5N', 12_000, 2400), line('l3', 1500, 'WITHDRAW', -45_000), line('l4', 1600, 'LOST', -90_000, 'Y1Y1Y')] },
  { id: 'k2', name: 'Bekzod', phone: '+998900002402', isActive: true, earned: 52_000, balance: 41_600, lines: [line('l5', 60, 'CARD', 9600, 'F9R3C', 12_000, 2400), line('l6', 2000, 'TOPUP', 20_000)] },
  { id: 'k3', name: 'Otabek', phone: '+998900002403', isActive: true, earned: 0, balance: 0, lines: [] as AccountLine[] },
];
const doneIds = new Map<string, Reply>();
const fallbacks = [{ id: 'x1', orderCode: 'K7M2P', restaurantName: L('Boboşer'), customerPaidFeeSom: 12_000, actualTaxiSom: null as number | null, dsLossSom: null as number | null, createdAt: ago(500) }, { id: 'x2', orderCode: 'E4RT6', restaurantName: L('Turon'), customerPaidFeeSom: 12_000, actualTaxiSom: 15_000, dsLossSom: 3000, createdAt: ago(3000) }];

function report(q: URLSearchParams): Report {
  const all = q.get('all') === '1', to = q.get('to') ?? today, from = all ? shiftDay(today, -200) : q.get('from') ?? today, one = q.get('restaurantId');
  const n = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1, part = one ? 0.3 : 1;
  const byDay = EMPTY ? [] : Array.from({ length: n }, (_, i) => { const date = shiftDay(from, i), x = Math.round(5 + rnd(Date.parse(date) / 864e5) * 20 * part); return { date, total: x + 3, delivered: x, cancelled: 3, revenueSom: x * 71_500 }; });
  const sum = (f: (d: (typeof byDay)[number]) => number): number => byDay.reduce((s, d) => s + f(d), 0), delivered = sum(d => d.delivered), revenue = sum(d => d.revenueSom);
  const shops = SHOPS.filter(s => !one || s[0] === one).map((s, i) => ({ restaurantId: s[0], name: L(s[1]), total: Math.round(delivered / (i + 2)) + 4, delivered: Math.round(delivered / (i + 2)), cancelled: i % 3 ? 2 : 4, revenueSom: Math.round(revenue / (i + 2)), dsShareSom: 0, avgPrepMinutes: i === 4 ? null : 18 + i * 3, avgStars: i === 3 ? null : 4.9 - i * 0.2 }));
  return { range: { all, from: all ? null : from, to: all ? null : to, days: all ? null : n }, previousRange: all ? null : { from: shiftDay(from, -n), to: shiftDay(from, -1) },
    summary: { total: sum(d => d.total), delivered, cancelled: sum(d => d.cancelled), inProgress: 0, revenueSom: revenue, dsShareSom: delivered * 5000, cardSom: Math.round(revenue * 0.7), cashSom: Math.round(revenue * 0.3), cardOrders: Math.round(delivered * 0.7), cashOrders: Math.round(delivered * 0.3), avgCheckSom: delivered ? 71_500 : 0 },
    compare: all ? null : { deliveredPct: 24, revenuePct: 19, dsSharePct: 21, avgCheckPct: -4, prevDelivered: 100, prevRevenueSom: 1, prevCancelled: sum(d => d.cancelled) + 6, prevAvgDeliveryMinutes: 41 },
    cancelReasons: EMPTY ? [] : [['CUSTOMER', 'Mijoz bekor qildi'], ['RESTAURANT_REJECTED:UNAVAILABLE', 'Restoran rad etdi: mahsulot tugagan'], ['RESTAURANT_EXPIRED', 'Restoran javob bermadi'], ['PAYMENT_EXPIRED', 'Tölov vaqti ötdi'], ['ADMIN', 'Administrator bekor qildi'], ['RESTAURANT_REJECTED:BUSY', 'Restoran rad etdi: band'], ['NO_TAXI', 'Taksi topilmadi'], ['OTHER', 'Boşqa']].map(([key, label], i) => ({ key: key!, label: label!, count: 14 - i * 2 || 1 })).filter(x => x.count > 0),
    restaurants: EMPTY ? [] : shops, byHour: Array.from({ length: 24 }, (_, hour) => { const t = EMPTY || hour < 9 || hour > 23 ? 0 : Math.round(3 + 20 * Math.exp(-((hour - 19) ** 2) / 14) + 12 * Math.exp(-((hour - 12) ** 2) / 4)); return { hour, total: t, delivered: Math.round(t * 0.85), revenueSom: Math.round(t * 0.85) * 71_500 }; }), byDay,
    topDishes: EMPTY ? [] : ['Oş, 1 kişilik', 'Lavaş', 'Pitsa Margarita', 'Şaşlik', 'Fri', 'Manti'].map((name, i) => ({ name, restaurantName: L(SHOPS[i]![1]), quantity: 90 - i * 13, revenueSom: 1 })),
    delivery: { avgDeliveryMinutes: EMPTY ? null : 36, modes: [['COURIER', 60, 31], ['TAXI', 30, 44], ['SELF', 12, 22], ['PICKUP', 9, null]].map(m => ({ mode: m[0] as string, total: 1, delivered: EMPTY ? 0 : m[1] as number, avgMinutes: m[2] as number | null })) }, customers: EMPTY ? { unique: 0, newCount: 0, returningCount: 0 } : { unique: 118, newCount: 74, returningCount: 44 } };
}

/** null = not a money question. ?mute=1: every mark gets no answer. */
export function answerMoney(method: string, path: string, body: Record<string, unknown>): Reply | null {
  const [route = '', query = ''] = path.replace('/api/v1/admin', '').split('?'), q = new URLSearchParams(query), post = method === 'POST';
  const own = /^\/(money|payouts|payout-cards|refunds|commission|cards|pool|courier-money|courier-taxi-fallbacks|reports)(\/|$)/.test(route);
  if (!own) return null;
  if (post && MUTE) return { status: 0, body: null };
  if (route === '/reports') return ok(report(q));
  if (route === '/money') return ok(EMPTY ? { reviews: [], stale: [], actions: [] } : { reviews, stale, actions: ['ORDER_RESOLVED', 'REFUNDED', 'NOT_OURS', 'OTHER'].map(action => ({ action, label: action })) });
  let m = /^\/money\/reviews\/(\w+)\/(handle|link)$/.exec(route);
  if (m) { const x = reviews.find(r => r.id === m![1]); if (!x) return no(404, 'NOT_FOUND'); if (m[2] === 'link' && body.orderId === 'o-N7TB2') return no(409, 'ORDER_NOT_LINKABLE'); reviews = reviews.filter(r => r !== x); stale = [...stale]; return ok({ ok: true, result: 'HANDLED', orderCode: m[2] === 'link' ? x.candidates.find(c => c.orderId === body.orderId)?.orderCode : undefined }); }
  if (route === '/payouts') {
    const to = q.get('to') ?? today, from = q.get('from') ?? shiftDay(today, 1 - Number(q.get('days') ?? 7)), keys = [...new Set(days.map(d => d.key))].filter(k => k >= from && k <= to).sort().reverse();
    return ok({ days: EMPTY ? [] : keys.map(date => ({ date, restaurants: days.filter(d => d.key === date).map(rowOf) })), inProgress: EMPTY ? [] : [{ restaurantId: 'turon', name: 'Turon', orders: 2, amountSom: 143_000 }] });
  }
  m = /^\/payouts\/([\d-]+)\/(\w+)(?:\/(paid|unpaid))?$/.exec(route);
  if (m) {
    const d = days.find(x => x.key === m![1] && x.id === m![2]);
    if (!d) return no(404, 'NOT_FOUND');
    if (m[3] === 'unpaid') { if (!d.paid) return no(409, 'CHANGED'); d.paid = null; return ok({ ok: true }); }
    if (m[3] === 'paid') { const due = sums(d).payableSom; if (d.paid) return no(409, 'ALREADY_PAID'); if (body.expectedSom !== due) return no(409, 'CHANGED', { amountSom: due }); d.paid = { amountSom: due, at: new Date().toISOString(), byName: 'Sulton' }; return ok({ ok: true, amountSom: due }); }
    const full: PayoutDay = { date: d.key, ...rowOf(d), orders: d.orders.map(([code, c, s, openTicket], i) => ({ code, at: ago(300 + i * 47), collectedSom: c, commissionSom: s, openTicket })), refunds: d.refund ? [{ number: 7, orderCode: 'V4V4V', at: ago(500), amountSom: d.refund, status: 'SENT' }] : [] };
    return ok(full);
  }
  m = /^\/payout-cards\/(\w+)$/.exec(route);
  if (m) { if (!/^(9860|8600|5614)/.test(String(body.number))) return no(400, 'CARD_NUMBER_INVALID'); cardsOf.set(m[1]!, String(body.number)); return ok({ ok: true, number: body.number }); }
  if (route === '/refunds') return ok({ open: EMPTY ? [] : refunds.filter(r => !['CONFIRMED', 'REJECTED'].includes(r.status)), recent: EMPTY ? [] : refunds.filter(r => ['CONFIRMED', 'REJECTED'].includes(r.status)) });
  m = /^\/refunds\/(\w+)(?:\/(sent|confirm))?$/.exec(route);
  if (m) {
    const r = refunds.find(x => x.id === m![1]);
    if (!r) return no(404, 'NOT_FOUND');
    if (!m[2]) return ok(r);
    if (m[2] === 'sent' && body.bankReference === '1111') return no(409, 'REFERENCE_USED');
    const st = m[2] === 'sent' ? 'SENT' : 'CONFIRMED';
    Object.assign(r, { status: st, canSend: false, canConfirm: st === 'SENT', confirmNote: body.note ?? null, events: [...r.events, { at: new Date().toISOString(), actor: 'ADMIN', action: st }] });
    return ok({ ok: true });
  }
  if (route === '/commission') return ok({ statements: EMPTY ? [] : statements });
  m = /^\/commission\/(\w+)\/settle$/.exec(route);
  if (m) { const x = statements.find(s => s.restaurantId === m![1])!; if (!x.due.count) return no(409, 'NOTHING_DUE'); const amountSom = x.due.amountSom; x.due = { count: 0, amountSom: 0 }; return ok({ ok: true, settlementNumber: 12, count: 1, amountSom }); }
  if (route === '/cards') return ok({ cards: EMPTY ? [] : cards.map(c => ({ id: c.id, last4: c.last4, masked: '', status: c.status, restaurant: c.restaurantName || 'Platforma', platform: c.platform, restaurantPhone: c.restaurant?.phone ?? null })) });
  m = /^\/cards\/(\w+)(\/decision)?$/.exec(route);
  if (m) { const c = cards.find(x => x.id === m![1])!; if (m[2]) { if (c.status !== 'PENDING') return no(409, 'ALREADY_DECIDED'); c.status = body.decision === 'APPROVE' ? 'ACTIVE' : 'REJECTED'; return ok({ ok: true, last4: c.last4 }); } return ok(c); }
  if (route === '/pool') return ok({ capSom: 38_000_000, days: 30, cards: cards.filter(c => c.platform).map(c => { const percent = c.status === 'ACTIVE' ? Math.round(c.turnover / 380_000) : null; return { id: c.id, last4: c.last4, status: c.status, holderName: c.holderName, turnoverSom: c.turnover, percent, level: percent === null || percent < 70 ? 'OK' : percent < 90 ? 'MID' : 'HIGH' }; }), restaurants: SHOPS.map(s => ({ slug: s[0], name: L(s[1]), collectsToPlatform: collect.get(s[0]) })) });
  if (route === '/pool/cards') { const n = String(body.number); if (!/^(9860|8600|5614)/.test(n)) return no(400, 'CARD_NUMBER_INVALID'); cards.push({ id: `n${cards.length}`, last4: n.slice(-4), status: 'PENDING', holderName: String(body.holderName), createdAt: new Date().toISOString(), number: n, restaurant: null, platform: true, restaurantName: '', turnover: 0 }); return { status: 201, body: { ok: true, last4: n.slice(-4) } }; }
  if (route === '/pool/collect') { if (body.slug === 'temurbek') return no(409, 'OPEN_PAYMENTS', { count: 2 }); collect.set(String(body.slug), body.on === true); return ok({ ok: true, result: body.slug === 'shirin' ? 'MANUAL_MODE' : 'CHANGED' }); }
  if (route === '/courier-money') return ok({ couriers: EMPTY ? [] : couriers.map(c => ({ id: c.id, name: L(c.name), phone: c.phone, isActive: c.isActive, balance: { balanceSom: c.balance, earnedTodaySom: c.earned, cardEarningDueSom: 0, cashFoodHeldSom: 0, dsShareDebtSom: 0 } })), taxiFallbacks: EMPTY ? [] : fallbacks });
  m = /^\/courier-money\/(\w+)\/(account|topup|withdraw)$/.exec(route);
  if (m) {
    const c = couriers.find(x => x.id === m![1])!;
    if (m[2] === 'account') return ok({ courierId: c.id, balanceSom: c.balance, entries: c.lines });
    const id = String(body.requestId), was = doneIds.get(id);
    if (was) return was;
    const a = Number(body.amountSom) * (m[2] === 'topup' ? 1 : -1);
    if (c.balance + a < 0 && a < 0) return no(409, 'BALANCE_TOO_LOW');
    c.balance += a; c.lines.unshift(line(id, 0, a > 0 ? 'TOPUP' : 'WITHDRAW', a));
    const r = ok({ courierName: c.name, amountSom: Math.abs(a), balanceAfter: { balanceSom: c.balance } }); doneIds.set(id, r); return r;
  }
  m = /^\/courier-taxi-fallbacks\/(\w+)\/settle$/.exec(route);
  if (m) { const f = fallbacks.find(x => x.id === m![1])!; f.actualTaxiSom = Number(body.actualTaxiSom); f.dsLossSom = f.actualTaxiSom - f.customerPaidFeeSom; return ok({ ok: true }); }
  return no(404, 'NOT_FOUND');
}
