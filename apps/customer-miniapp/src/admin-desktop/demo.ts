import type { AppInfo, Host, HostEvent, Reply } from './core/host';
import { answerControl, demoPicture, pointOf, quietNow } from './demoControl';
import { answerMoney } from './demoMoney';
import { answerMore, counts } from './demoMore';
import type { Attention, CourierBoard, Order, Problem, RestaurantPoint, Today, TrackKey, TrackStep } from './core/types';

/** Invented orders for developing the screens in a plain browser (`vite --mode admin-desktop`, /admin-desktop.html). Never part of a build. ?login=1 starts at the sign-in, ?empty=1 has no orders, ?long=1 has long names. */
const q = new URLSearchParams(location.search);
const T0 = Date.now();
const ago = (min: number): string => new Date(T0 - min * 60_000).toISOString();
const LONG = q.get('long') === '1';

const SHOPS: Array<[string, string, number, number]> = [['bobosher', 'Bobosher osh', 40.0262, 65.6632], ['tengsiz', 'Tengsiz Food', 40.0275, 65.6664], ['sifat', 'Sifat Food', 40.0298, 65.6585], ['turon', 'Turon', 40.0330, 65.6712], ['shirin', 'Şirin', 40.0305, 65.6729],
  ['temurbek', 'Temurbek', 40.0341, 65.6640], ['asl', 'Asl Market', 40.0318, 65.6608]];
const shop = (id: string): [string, string, number, number] => SHOPS.find(s => s[0] === id)!;

const FLOW: TrackKey[] = ['PLACED', 'PAID', 'ACCEPTED', 'READY', 'ON_WAY', 'DONE'];
const LABEL: Record<TrackKey, string> = { PLACED: 'Tuşdi', PAID: 'Tölandi', ACCEPTED: 'Qabul', READY: 'Tayyor', ON_WAY: 'Yölda', DONE: 'Yetkazildi', CLOSED: 'Bekor' };
function track(times: Partial<Record<TrackKey, number>>, cash: boolean): TrackStep[] {
  const flow = FLOW.filter(k => !(cash && k === 'PAID'));
  const last = flow.reduce((n, k, i) => (times[k] !== undefined ? i : n), 0);
  return flow.map((key, i): TrackStep => ({ key, label: LABEL[key], at: times[key] === undefined ? null : ago(times[key]!), state: i === last && last < flow.length - 1 ? 'CURRENT' : i <= last ? 'DONE' : 'FUTURE' }));
}

type Seed = { code: string; r: string; pay: 'CARD' | 'CASH'; mode: string; status: string; t: Partial<Record<TrackKey, number>>; at: [number, number] | null; name: string; phone: string; nth: number; addr: string; roadM: number | null; items: Array<[string, number, number]>; extra?: number; acts: string[]; move?: boolean; courier?: string; taxi?: string };
function make(s: Seed): Order {
  const [id, name] = shop(s.r);
  const items = s.items.map(([n, quantity, subtotalSom]) => ({ name: LONG ? `${n} maxsus katta porsiya qöşimça sous va salat bilan` : n, quantity, subtotalSom }));
  const tr = track(s.t, s.pay === 'CASH');
  const text: Partial<Record<TrackKey, string>> = { PLACED: 'Buyurtma tuşdi', PAID: 'Tölov tasdiqlandi', ACCEPTED: 'Restoran qabul qildi', READY: 'Tayyor böldi', ON_WAY: 'Yölga çiqdi', DONE: 'Yetkazildi' };
  return {
    code: s.code, createdAt: ago(s.t.PLACED ?? 0), status: s.status, stage: s.t.DONE !== undefined ? 'DELIVERED' : 'IN_PROGRESS', restaurantId: id, restaurantName: LONG ? `${name} oilaviy restorani va kafesi` : name,
    restaurantPhone: `+99890000${String(SHOPS.findIndex(x => x[0] === id) + 2101)}`, restaurantPhone2: s.r === 'turon' ? '+998900002199' : null, totalSom: items.reduce((n, i) => n + i.subtotalSom, 0) + (s.extra ?? 0), shortage: null,
    paid: s.t.PAID !== undefined, accepted: s.t.ACCEPTED !== undefined, track: tr, closeReason: null, openTicketId: s.code === 'Q6T5N' ? 't1' : null, paymentMethod: s.pay, items,
    customer: { name: LONG ? 'Abdurahmonbek Abdujabborovning akasi' : s.name, phone: s.phone, telegramUserId: null, channel: 'APP', earlierOrders: s.nth - 1 },
    delivery: { mode: s.mode, address: LONG ? `${s.addr}, kök darvozali ikki qavatli uy, eski choyxona orqasidagi tor köça oxirida` : s.addr, lat: s.at?.[0] ?? null, lng: s.at?.[1] ?? null, taxiCompany: s.taxi ?? null, courierName: s.courier ?? null,
      confirmedBy: s.t.DONE === undefined ? null : s.mode === 'COURIER' ? 'COURIER' : 'TAXI', deliveredAt: s.t.DONE === undefined ? null : ago(s.t.DONE), customerReceivedAt: null, roadM: s.roadM, canChangeAddress: s.move ?? false },
    adminActions: s.acts, rating: null, tickets: 0, steps: tr.filter(x => x.at).map(x => ({ at: x.at!, text: text[x.key] ?? x.label })),
  };
}

let orders: Order[] = q.get('empty') === '1' ? [] : [
  make({ code: 'W7P2H', r: 'bobosher', pay: 'CARD', mode: 'COURIER', status: 'READY', t: { PLACED: 34, PAID: 32, ACCEPTED: 28, READY: 7 }, at: [40.0235, 65.6731], name: 'Şerzod', phone: '+998900002212', nth: 4, addr: 'Oq oltin köçasi, maktab yonida', roadM: 970, items: [['Oş', 3, 99000], ['Salat', 1, 8000]], extra: 5000, acts: ['BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI'], move: true }),
  make({ code: 'K4M8T', r: 'tengsiz', pay: 'CASH', mode: 'COURIER', status: 'AWAITING_RESTAURANT_ACCEPTANCE', t: { PLACED: 5 }, at: [40.0374, 65.6677], name: 'Nodira', phone: '+998900002233', nth: 4, addr: 'Mustaqillik köçasi, 14-uy', roadM: 1300, items: [['Lavaş', 2, 56000], ['Fri', 1, 18000], ['Cola 1 l', 1, 12000]], acts: ['ACCEPT', 'REJECT'] }),
  make({ code: 'N5C9W', r: 'tengsiz', pay: 'CARD', mode: 'TAXI', status: 'READY', t: { PLACED: 41, PAID: 40, ACCEPTED: 38, READY: 20, ON_WAY: 14 }, at: [40.0249, 65.6601], name: 'Otabek', phone: '+998900002255', nth: 3, addr: 'Temir yöl orti, 8-uy', roadM: 1600, items: [['Hot-dog', 2, 40000], ['Fri', 1, 18000]], acts: ['TAXI_DELIVERED'], move: true, taxi: 'Joxa taksi' }),
  make({ code: 'Q6T5N', r: 'turon', pay: 'CARD', mode: 'COURIER', status: 'PREPARING', t: { PLACED: 16, PAID: 15, ACCEPTED: 12 }, at: [40.0299, 65.6765], name: 'Aziz', phone: '+998900002261', nth: 2, addr: 'Oq oltin köçasi, 30-uy', roadM: 1900, items: [['Qozon kabob', 1, 96000], ['Non', 4, 16000], ['Kompot', 1, 36000]], acts: ['MARK_READY', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI'], move: true }),
  make({ code: 'F9R3C', r: 'sifat', pay: 'CASH', mode: 'COURIER', status: 'READY', t: { PLACED: 31, ACCEPTED: 29, READY: 11, ON_WAY: 9 }, at: [40.0352, 65.6693], name: 'Malika', phone: '+998900002231', nth: 7, addr: 'Hamid Olimjon köçasi, 5-uy', roadM: 1400, items: [['Burger', 2, 52000], ['Çoy', 1, 12000]], acts: ['COURIER_DELIVERED'], move: true, courier: 'Jasur' }),
  make({ code: 'H8V4D', r: 'sifat', pay: 'CASH', mode: 'PICKUP', status: 'PREPARING', t: { PLACED: 6, ACCEPTED: 5 }, at: null, name: 'Kamola', phone: '+998900002246', nth: 1, addr: '', roadM: null, items: [['Pitsa', 1, 41000]], acts: ['MARK_READY'] }),
  make({ code: 'X2J7L', r: 'shirin', pay: 'CARD', mode: 'COURIER', status: 'PAYMENT_REVIEW', t: { PLACED: 3 }, at: [40.0389, 65.6622], name: 'Dilnoza', phone: '+998900002277', nth: 1, addr: 'Çölpon köçasi, 22-uy', roadM: 1600, items: [['Napoleon', 1, 75000]], acts: ['VERIFY_PAYMENT', 'REJECT'] }),
  make({ code: 'B7K2R', r: 'turon', pay: 'CARD', mode: 'COURIER', status: 'COMPLETED', t: { PLACED: 130, PAID: 129, ACCEPTED: 127, READY: 104, ON_WAY: 100, DONE: 88 }, at: [40.0312, 65.6643], name: 'Turğun', phone: '+998900002237', nth: 5, addr: 'Navoiy köçasi, 3-uy', roadM: 1100, items: [['Manti', 5, 60000]], acts: ['REOPEN_ORDER'], courier: 'Bekzod' }),
];

const problem = (kind: string, code: string | null, title: string, detail: string, min: number, severity: Problem['severity'], resolvable: boolean): Problem => {
  const o = orders.find(x => x.code === code);
  return { key: `${kind}:${code ?? 'x1'}`, kind, severity, title, detail, restaurant: o ? { id: o.restaurantId, name: o.restaurantName, phone: o.restaurantPhone } : null, orderCode: code, since: ago(min), ageSeconds: min * 60, acked: false, snoozeUntil: null, alarm: severity !== 'MEDIUM', notify: severity === 'MEDIUM', resolvable };
};
let problems: Problem[] = orders.length ? [
  problem('READY_NO_TAXI', 'W7P2H', 'Buyurtma tayyor, kuryer olmadi', '#W7P2H · 112 000 söm', 6.1, 'HIGH', true),
  problem('CASH_UNACCEPTED', 'K4M8T', 'Naqd buyurtma qabul qilinmadi', '#K4M8T · 86 000 söm', 4.2, 'CRITICAL', true),
  problem('MONEY_REVIEW', null, 'Mos kelmagan pul', '***8167 · 63 500 söm', 22, 'CRITICAL', false),
] : [];
const day = new Date(T0).toISOString().slice(0, 10);
function today(): Today {
  const active = orders.filter(o => o.stage === 'IN_PROGRESS'), done = orders.filter(o => o.stage === 'DELIVERED');
  return { day, orders: { total: orders.length, accepted: orders.length, delivered: done.length, cancelled: 0, inProgress: active.length }, revenueSom: 970000, cashSom: 210000, list: orders, active, generatedAt: ago(0) };
}
function attention(): Attention {
  const age = Math.floor((Date.now() - T0) / 1000);
  return { now: ago(0), quietActive: false, quiet: quietNow(), items: problems.map(p => ({ ...p, ageSeconds: (p.ageSeconds ?? 0) + age })), ...counts(),
    news: age < 6 ? [] : [{ key: 'NEW_ORDER:x2', kind: 'NEW_ORDER', title: 'Yangi buyurtma · Şirin', detail: '#X2J7L · 75 000 söm · karta', orderCode: 'X2J7L', at: ago(0) }] };
}
const board = (): CourierBoard => ({ couriers: [
  { id: 'k1', name: 'Jasur', phone: '+998900002241', isActive: true, state: 'DELIVERING', blockedUntil: null, position: { lat: 40.0321 + (Date.now() % 60000) / 6e7, lng: 65.6641, ageSec: 4 }, active: [{ deliveryId: 'd1', orderCode: 'F9R3C', status: 'PICKED_UP', restaurantName: 'Sifat Food' }], activeCount: 1, money: { cardEarningDueSom: 42_000, dsShareDebtSom: 8_000, netPayoutDueSom: 0, cashFoodHeldSom: 64_000, earnedTodaySom: 61_000 } },
  { id: 'k2', name: 'Bekzod', phone: '+998900002242', isActive: true, state: 'ONLINE', blockedUntil: null, position: { lat: 40.0287, lng: 65.6655, ageSec: 9 }, active: [], activeCount: 0, money: { cardEarningDueSom: 74_000, dsShareDebtSom: 6_000, netPayoutDueSom: 68_000, cashFoodHeldSom: 0, earnedTodaySom: 74_000 } }] });

export function answer(path: string, body: Record<string, unknown>, method = 'GET'): Reply {
  const more = answerControl(method, path, body) ?? answerMoney(method, path, body) ?? answerMore(method, path, body, orders);
  if (more) return more;
  const ok = (b: unknown): Reply => ({ status: 200, body: b });
  const [p = '', query = ''] = path.replace('/api/v1/admin', '').split('?');
  const search = (new URLSearchParams(query).get('q') ?? '').toLowerCase();
  if (p === '/auth/request-code') return { status: 202, body: { ok: true, validMinutes: 5 } };
  if (p === '/auth/verify') return body.code === '111111' ? ok({ signedIn: true }) : { status: 401, body: { error: 'INVALID_CODE' } };
  if (p === '/attention') return ok(attention());
  if (p === '/today') return ok(today());
  if (p === '/courier-board') return ok(board());
  if (p === '/courier-points') return ok({ restaurants: SHOPS.map(([id, name, lat, lng]): RestaurantPoint => { const p = pointOf(id); return { id, name, lat: p === undefined ? lat : p?.lat ?? null, lng: p === undefined ? lng : p?.lng ?? null, pickupAddress: null }; }) });
  if (p === '/orders') return ok({ list: orders.filter(o => o.restaurantName.toLowerCase().includes(search)) });
  if (p === '/attention/ack') { problems = problems.map(x => (x.key === body.key ? { ...x, acked: true, alarm: false, notify: false } : x)); return ok({ ok: true }); }
  if (p === '/attention/resolve') { problems = problems.filter(x => x.key !== body.key); return ok({ ok: true }); }
  const m = /^\/orders\/(\w+)\/(.+)$/.exec(p);
  const o = orders.find(x => x.code === m?.[1]);
  if (m && o) {
    if (m[2] === 'chat') return answerMore('POST', '/tickets/t1/reply', body, orders)!.status === 200 ? ok({ ok: true, ticketId: 't1' }) : { status: 500, body: null };
    if (m[2] === 'address/preview') return ok({ oldSom: 10000, newSom: body.arrived ? 21000 : 14000, arrived: body.arrived, roadM: 2100, collectSom: 14000, onCardSom: null });
    if (m[2] === 'address') { orders = orders.map(x => (x === o ? { ...o, delivery: { ...o.delivery, lat: Number(body.lat), lng: Number(body.lng) } } : x)); return ok({ changed: true, newSom: 14000 }); }
    if (body.expectedStatus !== o.status) return { status: 409, body: { error: 'STALE' } };
    if (body.action === 'REJECT') return { status: 409, body: { error: 'STALE' } }; // to look at a refusal
    problems = problems.filter(x => x.orderCode !== o.code);
    return ok({ ok: true, status: o.status });
  }
  return { status: 404, body: { error: 'NOT_FOUND' } };
}

export function demoHost(): Host {
  const subs = new Set<(e: HostEvent) => void>();
  setInterval(() => subs.forEach(f => f({ event: 'tick' })), 5000);
  const calls: string[] = [];
  Object.assign(window, { demo: { calls, emit: (e: HostEvent) => subs.forEach(f => f(e)) } });
  return {
    api: async (method, path, body) => {
      if (method !== 'GET') calls.push(`${method} ${path} ${JSON.stringify(body)}`);
      await new Promise(r => setTimeout(r, 120));
      if (method !== 'GET' && q.get('mute') === '1') return { status: 0, body: null };
      return q.get('offline') === '1' ? { status: 0, body: null } : structuredClone(answer(path, (body ?? {}) as Record<string, unknown>, method));
    },
    upload: async (path, p) => {
      calls.push(`UPLOAD ${path} ${p.type} ${p.data.length}`);
      await new Promise(r => setTimeout(r, 120));
      return q.get('offline') === '1' ? { status: 0, body: null } : structuredClone(answer(path, {}, 'PUT'));
    },
    picture: async path => demoPicture(path),
    info: async (): Promise<AppInfo> => ({ signedIn: q.get('login') !== '1', version: 'namuna', server: '', autostart: false, seenNews: [] }),
    window: cmd => { calls.push(`window ${cmd}`); }, notices: () => undefined, copy: t => { calls.push(`copy ${t}`); }, save: async (name, text) => { calls.push(`save ${name} ${text.length}`); return 'saved'; }, autostart: async on => on, rememberNews: () => undefined, signOutLocal: () => undefined,
    listen: fn => { subs.add(fn); return () => subs.delete(fn); },
  };
}
