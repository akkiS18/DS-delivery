import type { Reply } from './core/host';
import type { AdminQuote } from './core/newOrder';
import type { CustomerDetail, CustomerProfile, DirectoryRow, MenuProduct, Order, Prepared, ShopChatRow, ShopThread, ThreadMessage, TicketRow, TicketThread } from './core/types';

/** Invented conversations, history, customers and a menu for the pages of stage 2 (see demo.ts). Never part of a build. ?old=1 answers like a server without these routes. */
const T0 = Date.now();
const ago = (min: number): string => new Date(T0 - min * 60_000).toISOString();
const ok = (body: unknown): Reply => ({ status: 200, body });
const no = (status: number, error: string): Reply => ({ status, body: { error } });
const LONG = new URLSearchParams(location.search).get('long') === '1', OLD = new URLSearchParams(location.search).get('old') === '1';

type Say = [who: 'c' | 'a', min: number, text: string];
interface Talk { id: string; person: string; code: string; shop: string; status: TicketRow['status']; by: string | null; says: Say[] }
const talks: Talk[] = [
  { id: 't2', person: 'c2', code: 'F9R3C', shop: 'Sifat Food', status: 'IN_PROGRESS', by: 'Sulton', says: [['c', 8, 'Assalomu alaykum. Kecha ham siz orqali olgandim, zo‘r edi.'], ['a', 7, 'Assalomu alaykum, Malika. Rahmat! Bugun ham tez yetkazamiz.'], ['c', 5, 'Buyurtmam qachon keladi? Yarim soat bo‘ldi.'], ['c', 4, 'Mehmonlar kelib qoldi, iltimos tezroq']] },
  { id: 't1', person: 'c3', code: 'Q6T5N', shop: 'Turon', status: 'OPEN', by: null, says: [['c', 9, 'Kuryer raqamini bering']] },
  { id: 't3', person: 'c4', code: '—', shop: 'Buyurtmasiz', status: 'IN_PROGRESS', by: 'Dilmurod', says: [['c', 40, 'Restoran ochiqmi hozir?'], ['a', 38, 'Ha, soat 23:00 gacha ochiq.'], ['c', 24, 'Rahmat, tushundim']] },
  { id: 'h1', person: 'c5', code: 'B7K2R', shop: 'Turon', status: 'RESOLVED', by: 'Dilmurod', says: [['c', 300, 'Assalomu alaykum, palovning guruchi xom ekan'], ['a', 296, 'Uzr so‘raymiz. Restoranga hozir aytamiz. Pulning bir qismini qaytaraylikmi?'], ['c', 293, 'Yo‘q, shart emas. Keyingi safar yaxshi bo‘lsa bo‘ldi'], ['a', 281, 'Rahmat! Restoran bilan gaplashdik.']] },
  { id: 'h2', person: 'c1', code: '—', shop: 'Buyurtmasiz', status: 'RESOLVED', by: 'Sulton', says: [['c', 1700, 'Naqd nega yopiq?'], ['a', 1690, 'Tekshirib, yozamiz.']] },
];
interface Person { id: string; name: string; phone: string | null; n: number; som: number; last: number; cash: boolean; blocked: boolean; strikes: Array<[string, number, string | null]>; places: Array<[string, number, number]> }
const people: Person[] = [
  { id: 'c1', name: 'Şerzod', phone: '+998900002212', n: 3, som: 287000, last: 34, cash: true, blocked: false, strikes: [], places: [['Oq oltin köçasi, maktab yonida', 40.0235, 65.6731], ['Bobur köçasi, 12-uy', 40.0312, 65.6601], ['Bozor, 3-qator', 40.0308, 65.6591]] },
  { id: 'c2', name: 'Malika', phone: '+998900002231', n: 6, som: 412000, last: 31, cash: true, blocked: false, strikes: [], places: [['Hamid Olimjon köçasi, 5-uy', 40.0352, 65.6693]] },
  { id: 'c3', name: 'Aziz', phone: '+998900002261', n: 1, som: 148000, last: 16, cash: true, blocked: false, strikes: [], places: [['Oq oltin köçasi, 30-uy', 40.0299, 65.6765]] },
  { id: 'c4', name: 'Zafar', phone: '+998900002218', n: 1, som: 54000, last: 200, cash: false, blocked: false, strikes: [['s1', 5000, 'mijoz eşikda bölmadi, telefonni kötarmadi']], places: [] },
  { id: 'c5', name: 'Nargiza', phone: '+998900002229', n: 4, som: 466000, last: 300, cash: true, blocked: false, strikes: [], places: [['Navoiy köçasi, 3-uy', 40.0312, 65.6643]] },
  { id: 'c6', name: 'Jamşid', phone: '+998900002271', n: 0, som: 0, last: 14000, cash: false, blocked: true, strikes: [], places: [] },
  ...['Sardor', 'Gulnora', 'Botir', 'Laylo', 'Turğun', 'Farruh', 'Dildora', 'Kamola', 'Uluğbek', 'Madina', 'Otabek', 'Dilnoza', 'Sevara'].map((name, i): Person => ({ id: `p${i}`, name, phone: `+9989000023${String(i).padStart(2, '0')}`, n: (i * 5) % 12, som: ((i * 5) % 12) * 71000, last: 900 + i * 1300, cash: true, blocked: false, strikes: [], places: [] })),
];
const person = (id: string): Person => people.find(p => p.id === id)!;
const NAME = (n: string): string => (LONG ? `${n}jon Abdujabborovaning katta opasi` : n);
const row = (t: Talk): TicketRow => {
  const last = t.says.at(-1)!, open = t.status !== 'RESOLVED';
  let n = 0;
  for (let i = t.says.length - 1; i >= 0 && t.says[i]![0] === 'c'; i--) n++;
  return { id: t.id, number: 40 + talks.indexOf(t), status: t.status, assignedAdminName: t.by, mine: t.status === 'IN_PROGRESS' && t.by === 'Sulton', orderCode: t.code, restaurantName: t.shop, customerName: NAME(person(t.person).name),
    createdAt: ago(t.says[0]![1]), lastAt: ago(last[1]), lastFrom: last[0] === 'c' ? 'CUSTOMER' : 'ADMIN', lastText: last[2], waiting: open && last[0] === 'c', unanswered: open ? n : 0, seen: false };
};
const threadOf = (t: Talk): TicketThread => {
  const c = person(t.person);
  return { ticket: { ...row(t), resolvedAt: t.status === 'RESOLVED' ? ago(t.says.at(-1)![1] - 1) : null }, order: { code: t.code, status: '', totalSom: 0, restaurantName: t.shop, items: '' }, me: '1', customer: { id: c.id, name: NAME(c.name), phone: c.phone, viaApp: t.id !== 't2', earlierOrders: c.n },
    customerSeenAt: ago(6), messages: t.says.map(([w, min, text], i): ThreadMessage => ({ id: `${t.id}-${i}`, from: w === 'c' ? 'CUSTOMER' : 'ADMIN', text, at: ago(min), byName: w === 'a' ? t.by : null, failed: false, deleted: false })), others: [{ telegramId: '2', name: 'Dilmurod' }] };
};

type Chat = ShopThread & { waiting: number };
const chat = (id: string, kind: 'DS' | 'FEEDBACK', rid: string, name: string, code: string | null, waiting: number, says: Array<['r' | 'a' | 'c', number, string, 'WAITING'?]>): Chat => ({
  chat: { id, kind, restaurantId: rid, restaurantName: name, restaurantPhone: '+998900002102', orderCode: code }, rating: kind === 'FEEDBACK' ? { stars: 5, note: null } : null, waiting,
  messages: says.map(([w, min, text, call], i) => ({ id: `${id}-${i}`, from: w === 'r' ? 'RESTAURANT' : w === 'a' ? 'ADMIN' : 'CUSTOMER', text, at: ago(min), seen: true, byName: w === 'a' ? 'Dilmurod' : null, call: call ? { phone: '+998900002102', state: call } : null })),
});
const chats: Chat[] = [
  chat('g1', 'DS', 'tengsiz', 'Tengsiz Food', 'K4M8T', 1, [['r', 100, 'Fri tugadi, ilovadan ham olib qo‘ydik'], ['a', 98, 'Rahmat, tushundim'], ['r', 4, 'Menga qo‘ng‘iroq qiling', 'WAITING']]),
  chat('g2', 'DS', 'turon', 'Turon', null, 0, [['r', 60, 'Lag‘mon bugun yo‘q']]), chat('g3', 'DS', 'sifat', 'Sifat Food', null, 0, [['a', 1500, 'Pul o‘tkazildi']]),
  chat('g4', 'FEEDBACK', 'shirin', 'Şirin', 'B7K2R', 0, [['c', 64, 'Tort juda zo‘r'], ['r', 60, 'Rahmat!']]),
];
const chatRow = (c: Chat): ShopChatRow => { const m = c.messages.at(-1)!; return { id: c.chat.id, kind: c.chat.kind, restaurantId: c.chat.restaurantId, restaurantName: c.chat.restaurantName, orderCode: c.chat.orderCode, lastText: m.text, lastFrom: m.from, lastAt: m.at, unread: c.waiting, callWaiting: c.messages.some(x => x.call?.state === 'WAITING') }; };

const dish = (id: string, name: string, priceSom: number, isAvailable = true, weight: MenuProduct['weight'] = null): MenuProduct => ({ id, name, priceSom, isAvailable, weight });
const MENU = [dish('m1', 'Oş, 1 kişilik', 33000), dish('m2', 'Oş, 0,7 porsiya', 25000), dish('m3', 'Açiçuq salat', 8000), dish('m4', 'Non', 4000), dish('m5', 'Çoy', 3000), dish('m6', 'Qazi', 25000), dish('m7', 'Norin', 28000, false), dish('m8', 'Qozon kabob 1 kg (1 kg)', 160000, true, { minGrams: 200 }), dish('m9', 'Cola 1 l', 12000), dish('m10', 'Suv 0,5 l', 4000)];
const prepared: Prepared[] = [];
let made = 0;

const waitingCounts = (): { waitingTickets: number; waitingRestaurantChats: number } => ({ waitingTickets: talks.filter(t => row(t).waiting).length, waitingRestaurantChats: chats.filter(c => c.chat.kind === 'DS' && (c.waiting > 0 || chatRow(c).callWaiting)).length });
export const counts = waitingCounts;

const profile = (p: Person): CustomerProfile => ({ id: p.id, name: NAME(p.name), phone: p.phone, channel: p.id === 'c1' ? 'TELEGRAM' : 'APP', cashAllowed: p.cash, blocked: p.blocked, delivered: p.n, deliveredSom: p.som, cancelled: p.n % 3, lastRating: p.n ? 5 : null, places: p.places.map(([text, lat, lng], i) => ({ text, lat, lng, lastAt: ago(p.last + i * 9000) })) });

/** null = not one of these pages. */
export function answerMore(method: string, path: string, body: Record<string, unknown>, orders: Order[]): Reply | null {
  const [p = '', query = ''] = path.replace('/api/v1/admin', '').split('?');
  const q = new URLSearchParams(query), text = (q.get('q') ?? '').toLowerCase();
  if (OLD && (p.startsWith('/new-order') || p === '/customers/directory' || p.endsWith('/profile'))) return no(404, 'NOT_FOUND');
  if (p === '/tickets') return ok({ active: talks.filter(t => t.status !== 'RESOLVED').map(row).sort((a, b) => b.lastAt.localeCompare(a.lastAt)), resolved: [] });
  if (p === '/tickets/history') { const all = talks.filter(t => t.status === 'RESOLVED').map(row).filter(t => `${t.customerName} ${t.lastText} ${t.orderCode}`.toLowerCase().includes(text)); return ok({ items: q.get('cursor') ? all.slice(1) : all.slice(0, 1), nextCursor: q.get('cursor') || all.length < 2 ? null : '1_x' }); }
  const tm = /^\/tickets\/(\w+)(?:\/(\w+))?$/.exec(p), t = talks.find(x => x.id === tm?.[1]);
  if (tm && !t) return no(404, 'NOT_FOUND');
  if (t && tm) {
    if (!tm[2]) return ok(threadOf(t));
    if (tm[2] === 'reply') { if (String(body.text).includes('xato')) return no(409, 'NOT_YOURS'); t.says.push(['a', (T0 - Date.now()) / 60_000, String(body.text)]); t.by = 'Sulton'; t.status = 'IN_PROGRESS'; }
    else if (tm[2] === 'claim' || tm[2] === 'reopen') { t.by = 'Sulton'; t.status = 'IN_PROGRESS'; } else if (tm[2] === 'resolve') t.status = 'RESOLVED';
    else if (tm[2] === 'reassign') t.by = body.targetTelegramId === '1' ? 'Sulton' : 'Dilmurod';
    return ok({ ok: true });
  }
  if (p === '/restaurant-chats') return ok({ chats: chats.map(chatRow) });
  const done = /^\/restaurant-chats\/calls\/(.+)\/done$/.exec(p);
  if (done) { for (const c of chats) for (const m of c.messages) if (m.id === done[1] && m.call) m.call.state = 'DONE'; return ok({ result: 'DONE' }); }
  const cm = /^\/restaurant-chats\/(\w+)(\/messages)?$/.exec(p), c = chats.find(x => x.chat.id === cm?.[1]);
  const say = (x: Chat): Reply => { x.messages.push({ id: `n${Date.now()}`, from: 'ADMIN', text: String(body.text), at: new Date().toISOString(), seen: false, byName: 'Sulton', call: null }); return { status: 201, body: { result: 'SENT', chatId: x.chat.id } }; };
  if (cm && c) { if (cm[2]) return say(c); c.waiting = 0; return ok(c); }
  const fresh = /^\/restaurants\/(\w+)\/chat$/.exec(p);
  if (fresh) { const x = chat(`g${chats.length + 1}`, 'DS', fresh[1]!, orders.find(o => o.restaurantId === fresh[1])?.restaurantName ?? 'Restoran', null, 0, []); chats.unshift(x); return say(x); }
  if (p === '/customers/directory') {
    const f = q.get('filter');
    const list = people.filter(x => `${x.name.toLowerCase()} ${x.phone}`.includes(text.replace(/\s/g, '')) && (f === 'BLOCKED' ? x.blocked : f === 'CASH_OFF' ? !x.cash && !x.blocked : true));
    return ok({ customers: list.map((x): DirectoryRow => ({ id: x.id, name: NAME(x.name), phone: x.phone, delivered: x.n, deliveredSom: x.som, lastOrderAt: ago(x.last), cashAllowed: x.cash, blocked: x.blocked })), counts: { cashOff: people.filter(x => !x.cash && !x.blocked).length, blocked: people.filter(x => x.blocked).length }, nextOffset: null });
  }
  if (p === '/customers') return ok({ customers: people.filter(x => `${x.name.toLowerCase()} ${x.phone}`.includes(text)).map(x => ({ id: x.id, name: x.name, phone: x.phone, blocked: x.blocked, cashAllowed: x.cash, strikes: x.strikes.length })) });
  const pm = /^\/customers\/(\w+)(?:\/(.+))?$/.exec(p), who = people.find(x => x.id === pm?.[1]);
  if (pm && who) {
    if (pm[2] === 'profile') return ok(profile(who));
    if (method === 'POST') {
      if (pm[2] === 'block') who.blocked = true; else if (pm[2] === 'unblock') who.blocked = false;
      else if (pm[2] === 'strikes') { who.strikes.push([`s${Date.now()}`, 0, String(body.note)]); who.cash = false; } else { who.strikes = []; who.cash = true; }
      return ok({ ok: true });
    }
    const mine = orders.filter(o => o.customer.phone === who.phone);
    return ok({ id: who.id, name: NAME(who.name), phone: who.phone, strikes: who.strikes.length, cashAllowed: who.cash, blocked: who.blocked, manuallyBlocked: who.blocked, blockNote: who.blocked ? 'Uç marta soxta buyurtma bergan' : null, blockedAt: null,
      strikeLines: who.strikes.map(([id, min, note]) => ({ id, note, createdAt: ago(min), orderCode: null, revokedAt: null })), recentOrders: mine.map(o => ({ code: o.code, status: o.status, totalSom: o.totalSom, at: o.createdAt, payment: o.paymentMethod })) } satisfies CustomerDetail);
  }
  if (p === '/orders' && q.get('from')) {
    const past = Array.from({ length: 14 }, (_, i): Order => { const o = orders[i % Math.max(1, orders.length)]!; const at = Date.parse(`${q.get('from')}T14:40:00Z`) - i * 43 * 60_000, bad = i % 6 === 3;
      return { ...o, code: `${'GPCMTKVJHRNWXZ'[i]}${(i * 7) % 9}K${(i * 5) % 8}M`, createdAt: new Date(at).toISOString(), stage: bad ? 'CANCELLED' : 'DELIVERED', status: bad ? 'RESTAURANT_REJECTED' : 'COMPLETED', closeReason: bad ? 'Restoran rad etdi: taom tugagan' : null, rating: i % 3 === 0 && !bad ? 5 - (i % 2) : null, adminActions: [],
        track: o.track.map(x => ({ ...x, state: 'DONE' as const, at: x.at ?? o.createdAt })), delivery: { ...o.delivery, canChangeAddress: false, deliveredAt: bad ? null : new Date(at + (18 + (i * 5) % 24) * 60_000).toISOString(), confirmedBy: 'COURIER' } }; });
    const list = (orders.length ? past : []).filter(o => (q.get('stage') === 'ALL' || o.stage === q.get('stage')) && (q.get('payment') === 'ALL' || (o.paymentMethod === 'CASH') === (q.get('payment') === 'CASH')) && (q.get('delivery') === 'ALL' || o.delivery.mode === q.get('delivery')) && (!q.get('restaurantId') || o.restaurantId === q.get('restaurantId')));
    const good = list.filter(o => o.stage === 'DELIVERED'), from = Number(q.get('offset'));
    return ok({ summary: { total: list.length, delivered: good.length, cancelled: list.length - good.length, inProgress: 0, revenueSom: good.reduce((n, o) => n + o.totalSom, 0), cashSom: 0 }, list: list.slice(from, from + 10), hasMore: from + 10 < list.length, nextOffset: from + 10 < list.length ? from + 10 : null });
  }
  if (p.startsWith('/new-order/menu/')) return ok({ restaurant: { id: p.split('/')[3], name: '', isOpen: true }, products: MENU });
  if (p === '/new-order/quote') {
    const items = body.items as Array<{ productId: string; quantity: number; grams?: number }>, custom = body.custom as Array<{ name: string; priceSom: number; quantity: number }>;
    const lines = [...items.map(i => { const m = MENU.find(x => x.id === i.productId)!; const unitSom = i.grams ? (m.priceSom * i.grams) / 1000 : m.priceSom; return { productId: m.id, name: m.name, unitSom, quantity: i.quantity, subtotalSom: unitSom * i.quantity }; }), ...custom.map(x => ({ productId: '', name: x.name, unitSom: x.priceSom, quantity: x.quantity, subtotalSom: x.priceSom * x.quantity })), { productId: 'pk', name: 'Soboy idiş', unitSom: 5000, quantity: 1, subtotalSom: 5000, packaging: true }];
    const at = body.lat !== undefined;
    if (body.restaurantId === 'asl') return ok({ ok: false, issues: [{ kind: 'RESTAURANT_CLOSED', opensNext: null }], lines, totalSom: 0, roadM: null });
    return ok({ ok: true, lines, totalSom: lines.reduce((n, l) => n + l.subtotalSom, 0) + 5000, paymentOptions: { card: { state: 'FREE' }, cash: { available: true } }, estimatedPrepMinutes: 20, walkingAvailable: false, pickupAvailable: true, pickupPoint: null, nearby: null,
      courier: at ? { modeEnabled: true, available: true, priceSom: 10000, taxiBackup: true } : { modeEnabled: true, available: false, reason: 'NO_POINT', taxiBackup: true }, fare: at ? { ok: true, som: 10000, baseSom: 10000, surchargeSom: 0, roadM: 970, reason: null, onCard: true } : { ok: false, reason: 'NO_POINT' }, roadM: at ? 970 : null } satisfies AdminQuote);
  }
  if (p === '/new-order') {
    if ((body.custom as unknown[]).length > 2) return no(409, 'NARX_OZGARGAN');
    if (body.paymentMethod === 'CARD') return { status: 201, body: { state: 'ORDER', code: orders[0]?.code ?? 'W7P2H' } };
    const w = person(String(body.customerId));
    prepared.unshift({ id: `r${++made}`, status: 'WAITING', customerName: w.name, customerPhone: w.phone, viaTelegram: true, restaurantName: 'Bobosher osh', totalSom: Number(body.expectedTotalSom), deliveryFeeSom: Number(body.expectedDeliveryFeeSom ?? 0) || null, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(), orderCode: null });
    return { status: 201, body: { state: 'WAITING', preparedId: `r${made}`, expiresAt: prepared[0]!.expiresAt } };
  }
  if (p === '/new-order/prepared') return ok({ prepared });
  if (p.endsWith('/cancel')) { const x = prepared.find(r => p.includes(r.id)); if (x) x.status = 'CANCELLED'; return ok({ ok: true }); }
  return null;
}
