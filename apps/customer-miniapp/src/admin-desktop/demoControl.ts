import type { Company, CourierFull, CourierSettings, CourierStats, Delivery, KmTariff, Landmark, Platform, Promo, RestaurantFull, Slide, Strike, Surge, TaxiProblemDetail } from './core/control';
import type { Reply } from './core/host';

/** Invented couriers, restaurants, offers and places for the plain browser. Changes stay until the page is loaded again. */
const q = new URLSearchParams(location.search);
const LONG = q.get('long') === '1', EMPTY = q.get('empty') === '1';
const ago = (min: number): string => new Date(Date.now() - min * 60_000).toISOString();
const ok = (b: object = {}): Reply => ({ status: 200, body: { ok: true, ...b } });
const no = (status: number, error: string, more: object = {}): Reply => ({ status, body: { error, ...more } });
const long = (s: string, more: string): string => (LONG ? `${s} ${more}` : s);
let serial = 100;

const courier = (id: string, name: string, phone: string, transport: string, p: Partial<CourierFull> = {}): CourierFull => ({
  id, name: long(name, 'Abdurahmonbekov Abdujabborovich'), phone, transport, isActive: true, vehicleModel: null, vehicleColor: null, vehiclePlate: null, driverPhotoUrl: null, vehiclePhotoUrl: null, cashLimitSom: null, effectiveCashLimitSom: 300_000, isOnline: false, lastSeenAt: ago(3), createdAt: ago(60 * 24 * 40),
  blockedUntil: null, activeStrikes: 0, dutyOffReason: null, mockSeenAt: null, ...p });
let couriers: CourierFull[] = EMPTY ? [] : [
  courier('k1', 'Jasur', '+998900002241', 'MOTO', { vehicleModel: 'Honda Dio', vehicleColor: 'qora', vehiclePlate: '30 123 ABA', isOnline: true, activeStrikes: 1, cashLimitSom: 500_000, effectiveCashLimitSom: 500_000 }),
  courier('k2', 'Bekzod', '+998900002242', 'CAR', { vehicleModel: 'Chevrolet Spark', vehicleColor: 'oq', vehiclePlate: '30 A 777 AA', isOnline: true }),
  courier('k3', 'Sardor', '+998900002243', 'BIKE', { lastSeenAt: ago(190), dutyOffReason: 'MISSED_OFFERS' }),
  courier('k4', 'Umid', '+998900002244', 'FOOT', { lastSeenAt: ago(60 * 30), activeStrikes: 2, blockedUntil: new Date(Date.now() + 9 * 3_600_000).toISOString(), mockSeenAt: ago(600) }),
  courier('k5', 'Farhod', '+998900002245', 'MOTO', { isActive: false, lastSeenAt: null }),
];
let strikes: Array<Strike & { courierId: string }> = [
  { id: 's1', courierId: 'k1', kind: 'LATE', label: 'Keçikdi', note: null, deliveryId: 'd4', orderCode: 'T5R9B', createdBy: 'system', createdAt: ago(60 * 50), revokedAt: null, active: true },
  { id: 's2', courierId: 'k4', kind: 'CUSTOMER_COMPLAINT', label: '', note: 'Mijoz qöpol gapirdi dedi', deliveryId: null, orderCode: null, createdBy: 'admin', createdAt: ago(60 * 30), revokedAt: null, active: true },
  { id: 's3', courierId: 'k4', kind: 'MOCK_GPS', label: '', note: null, deliveryId: null, orderCode: 'M3X8K', createdBy: 'system', createdAt: ago(600), revokedAt: null, active: true },
  { id: 's4', courierId: 'k4', kind: 'LATE', label: '', note: null, deliveryId: null, orderCode: 'L2P6D', createdBy: 'system', createdAt: ago(60 * 24 * 41), revokedAt: null, active: false },
];
const del = (id: string, orderCode: string, status: string, min: number, r: [string, string], addressText: string, c: string | null, p: Partial<Delivery> = {}): Delivery => { const k = couriers.find(x => x.id === c); return {
  id, orderId: `o-${id}`, orderCode, orderStatus: 'READY', status, roundNo: 1, searchStartedAt: ago(min), assignedAt: k ? ago(min - 1) : null, pickedUpAt: null, deliveredAt: null, deliveryFeeSom: 14_000, dsShareSom: 1_000, suspiciousDelivery: false, deliveredDistanceM: null, paymentMethod: 'CARD', foodTotalSom: 64_000, isTest: false,
  restaurant: { id: r[0], name: long(r[1], 'oilaviy restorani') }, delivery: { addressText: long(addressText, 'kök darvozali ikki qavatli uy, eski choyxona orqasida'), phone: '+998900002231' }, courier: k ? { id: k.id, name: k.name, phone: k.phone } : null, courierLastLocationAt: k ? ago(0.3) : null,
  silentAlertedAt: null, silentEscalatedAt: null, lateAlertedAt: null, lostAt: null, lostDebtSom: null, mockDetected: false, customerDisputeAt: null, stats: null, ...p }; };
let deliveries: Delivery[] = EMPTY ? [] : [
  del('d1', 'F9R3C', 'PICKED_UP', 20, ['sifat', 'Sifat Food'], 'Hamid Olimjon köçasi, 5-uy', 'k1', { pickedUpAt: ago(9), paymentMethod: 'CASH', lateAlertedAt: ago(2) }),
  del('d2', 'W7P2H', 'SEARCHING', 7, ['bobosher', 'Bobosher osh'], 'Oq oltin köçasi, maktab yonida', null, { roundNo: 2, foodTotalSom: 107_000 }),
  del('d3', 'Q6T5N', 'ASSIGNED', 5, ['turon', 'Turon'], 'Oq oltin köçasi, 30-uy', 'k2', { deliveryFeeSom: 16_500, dsShareSom: 2_000, foodTotalSom: 148_000, silentAlertedAt: ago(1) }),
  del('d4', 'B7K2R', 'DELIVERED', 120, ['turon', 'Turon'], 'Navoiy köçasi, 3-uy', 'k2', { pickedUpAt: ago(100), deliveredAt: ago(88), deliveredDistanceM: 12, stats: { toRestaurantDistanceM: 640, toCustomerDistanceM: 1120, toRestaurantSec: 410, toCustomerSec: 720, avgSpeedKmh: 21.4, maxGapSec: 20 } }),
  del('d5', 'R3M7J', 'DELIVERED', 260, ['sifat', 'Sifat Food'], 'Bekat orqasi, 12-uy', 'k1', { pickedUpAt: ago(240), deliveredAt: ago(228), suspiciousDelivery: true, deliveredDistanceM: 540, customerDisputeAt: ago(220), stats: { toRestaurantDistanceM: 900, toCustomerDistanceM: 2100, toRestaurantSec: 380, toCustomerSec: 700, avgSpeedKmh: 26, maxGapSec: 190 } }),
  del('d6', 'C8N4V', 'FALLBACK_TAXI', 330, ['shirin', 'Şirin'], 'Ziyovuddin yöli, 40-uy', null, {}),
];
const stats = (days: number): CourierStats => ({ days, deliveries: EMPTY ? 0 : days * 4, zones: { z1: 'Markaz', z2: 'Ziyovuddin' }, groups: [
  { fromZoneId: 'z1', toZoneId: 'z1', transport: 'MOTO', deliveries: days * 2, medianToRestaurantMin: 5, medianToCustomerMin: 9, medianDistanceM: 1700, medianSpeedKmh: 24 }, { fromZoneId: 'z1', toZoneId: 'z2', transport: 'CAR', deliveries: days, medianToRestaurantMin: 6, medianToCustomerMin: 19, medianDistanceM: 8400, medianSpeedKmh: 38 }, { fromZoneId: 'z1', toZoneId: 'z1', transport: 'BIKE', deliveries: days, medianToRestaurantMin: 8, medianToCustomerMin: 14, medianDistanceM: 1500, medianSpeedKmh: 13 }],
  couriers: couriers.slice(0, 4).map((c, i) => ({ courierId: c.id, name: c.name, deliveries: Math.round(days * [1.9, 1.3, 0.6, 0.2][i]!), lost: i === 3 ? 1 : 0, noShow: i, suspicious: i === 0 ? 1 : 0, disputes: i === 0 ? 1 : 0, medianToCustomerMin: 9 + i * 2, medianSpeedKmh: 24 - i * 3 })) });
let settings: CourierSettings = { modeEnabled: true, taxiBackup: true, sharePercent: 10, offerAt: 'ACCEPTED', defaultCashLimitSom: 300_000 };
let tariff: KmTariff = { enabled: true, insideSom: 3_500, outsideSom: 4_500, minSom: 10_000, courierMaxM: 0 };
let surge: Surge | null = null;

// ---------------------------------------------------------------- restaurants
const SHOP: Array<[string, string]> = [['bobosher', 'Bobosher osh'], ['tengsiz', 'Tengsiz Food'], ['sifat', 'Sifat Food'], ['turon', 'Turon'], ['shirin', 'Şirin'], ['temurbek', 'Temurbek'], ['asl', 'Asl Market']];
let shops: RestaurantFull[] = SHOP.map(([id, name], i) => ({ id, slug: id, name: long(name, 'oilaviy restorani va kafesi'), isActive: id !== 'shirin', isPaused: id === 'asl' || id === 'temurbek', staffLinked: i % 2 === 0, hasPassword: i !== 4, hasFinancePin: i < 3, enabledCards: i === 5 ? 0 : 1, pendingCards: i === 3 ? 1 : 0,
  phone: i === 6 ? null : `+99890000${2101 + i}`, phone2: id === 'turon' ? '+998900002199' : null, address: long('Mustaqillik köçasi, 12-uy', 'bozor ruparasidagi ikki qavatli bino, birinçi qavat'), pausedUntil: id === 'temurbek' ? new Date(Date.now() + 2 * 86_400_000).toISOString() : null, pauseReason: id === 'temurbek' ? 'HOLIDAY' : null }));
const points = new Map<string, { lat: number; lng: number } | null>();
export const shopRows = (): RestaurantFull[] => shops;
export const pointOf = (id: string): { lat: number; lng: number } | null | undefined => points.get(id);

// ---------------------------------------------------------------- taxi, offers, places, settings
let companies: Company[] = EMPTY ? [] : [{ id: 'x1', name: 'Joxa taksi', isActive: true, login: 'joxa-taksi', operatorLinked: false, reachable: true }, { id: 'x2', name: 'Ekspress', isActive: true, login: null, operatorLinked: false, reachable: false }];
let problem: TaxiProblemDetail | null = EMPTY ? null : { id: 'tp1', orderCode: 'N5C9W', orderStatus: 'READY', restaurantName: 'Tengsiz Food', addressText: 'Temir yöl orti, 8-uy', attemptNo: 2, companyName: 'Joxa taksi', status: 'DECLINED', open: true, history: [{ attemptNo: 1, companyName: 'Joxa taksi', status: 'CANCELLED' }, { attemptNo: 2, companyName: 'Joxa taksi', status: 'DECLINED' }], companies: [{ id: 'x2', name: 'Ekspress' }] };
const DISHES = ['Lavaş', 'Lavaş qaldirma', 'Hot-dog', 'Burger', 'Fri', 'Donar', 'Pitsa kiçik', 'Pitsa katta', 'Nuggets', 'Cola 1 l', 'Çoy', 'Kompot'].map((n, i) => ({ id: `p${i}`, name: long(n, 'maxsus katta porsiya'), priceSom: 12_000 + i * 3_000, category: i < 4 ? 'Lavaş va burger' : i < 9 ? 'Issiq taomlar' : 'Içimliklar', isAvailable: i !== 7 }));
let promos: Promo[] = EMPTY ? [] : [
  { id: 'a1', title: '1+1 lavaş', isActive: true, maxFreePerOrder: 2, restaurantId: 'tengsiz', restaurantName: 'Tengsiz Food', productIds: ['p0', 'p1'], dishes: DISHES.slice(0, 2) },
  { id: 'a2', title: 'Donar 3+1', isActive: false, maxFreePerOrder: null, restaurantId: 'sifat', restaurantName: 'Sifat Food', productIds: [], dishes: [] }];
const slide = (id: string, title: string, position: number, p: Partial<Slide> = {}): Slide => ({ id, title: long(title, 'bayram aksiyasi uchun maxsus'), position, isActive: true, restaurantId: null, restaurantName: null, promotionId: null, promotionTitle: null, hasImage: true, imageVersion: 1, live: true, headline: null, subline: null, tone: null, productId: null, productName: null, cutoutVersion: null, ...p });
let slides: Slide[] = EMPTY ? [] : [slide('b1', 'Yangi yil', 0), slide('b2', '1+1 lavaş', 1, { promotionId: 'a1', promotionTitle: '1+1 lavaş', restaurantId: 'tengsiz', restaurantName: 'Tengsiz Food', headline: 'Lavaş 1+1', subline: 'bittasi sovğa', tone: 'AMBER', cutoutVersion: 1 }), slide('b3', 'Turon kabob', 2, { restaurantId: 'turon', restaurantName: 'Turon', headline: 'Qozon kabob', tone: 'BROWN' }), slide('b4', 'Asl Market', 3, { restaurantId: 'asl', restaurantName: 'Asl Market', live: false }), slide('b5', 'Yangi slayd', 4, { hasImage: false, imageVersion: null, isActive: false, live: false })];
let landmarks: Landmark[] = EMPTY ? [] : ([['Markaziy bozor', 'MARKET', 40.0301, 65.6651], ['1-maktab', 'SCHOOL', 40.0269, 65.6702], ['Jome masjidi', 'MOSQUE', 40.0352, 65.6612], ['Markaziy dorixona', 'PHARMACY', 40.0287, 65.6689], ['Avtobekat', 'BUS_STOP', 40.0238, 65.6601], ['Şifoxona', 'HOSPITAL', 40.0371, 65.6728], ['Paxta zavodi', 'FACTORY', 40.0221, 65.6759]] as const).map(([name, kind, lat, lng], i) => ({ id: `l${i}`, name: long(name, 'eski bozor yonidagi'), kind, lat, lng, isActive: i !== 6 }));
type Zone = { id: string; name: string; isActive: boolean; polygon: Array<[number, number]>; updatedAt: string };
let zones: Zone[] = EMPTY ? [] : [{ id: 'z1', name: 'Markaz', isActive: true, polygon: [[40.0205, 65.6560], [40.0215, 65.6770], [40.0320, 65.6810], [40.0405, 65.6740], [40.0395, 65.6570], [40.0300, 65.6530]], updatedAt: ago(9000) }, { id: 'z2', name: 'Ziyovuddin', isActive: false, polygon: [[40.0205, 65.6560], [40.0300, 65.6530], [40.0310, 65.6420], [40.0190, 65.6440]], updatedAt: ago(9000) }];
let platform: Platform = { payments: { open: true, gateActive: true, mode: 'MANUAL', blockers: [] }, cash: { enabled: true, maxOrderSom: 200_000 }, fee: { mode: 'LINE', percentBp: 0, lineSom: 5_000, lineWaived: true }, taxiMode: 'READY' };
let quiet: { from: string; to: string } | null = { from: '23:00', to: '09:00' };
export const quietNow = (): { from: string; to: string } | null => quiet;

const PASS = { password: 'namuna-7423' };
export const demoPicture = (path: string): string | null => {
  const s = slides.find(x => path.includes(`/promo/banners/${x.id}/`));
  if (!s?.hasImage) return null;
  const c = ['#1a5fae', '#f0a92e', '#8a5a3c', '#0b6b4c', '#5a2673'][slides.indexOf(s) % 5];
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="320"><rect width="640" height="320" fill="${c}"/><circle cx="500" cy="170" r="110" fill="#fff" opacity=".25"/><text x="40" y="180" font-family="sans-serif" font-weight="700" font-size="52" fill="#fff">${s.title}</text></svg>`)}`;
};

export function answerControl(method: string, path: string, body: Record<string, unknown>): Reply | null {
  const [p = '', query = ''] = path.replace('/api/v1/admin', '').split('?');
  const seg = p.split('/').slice(1), get = method === 'GET';
  const merge = <T extends { id: string }>(list: T[], id: string, x: object): T[] => list.map(y => (y.id === id ? { ...y, ...x } : y));
  if (seg[0] === 'couriers') {
    const id = seg[1], c = couriers.find(x => x.id === id);
    if (!id) {
      if (get) return ok({ couriers, testOrdersEnabled: false });
      if (couriers.some(x => x.phone === body.phone)) return no(409, 'COURIER_EXISTS');
      couriers = [...couriers, courier(`k${++serial}`, String(body.name), String(body.phone), String(body.transport), { lastSeenAt: null, ...(body as object) })];
      return { status: 201, body: { ok: true, name: body.name, phone: body.phone, ...PASS } };
    }
    if (!c) return no(404, 'COURIER_NOT_FOUND');
    if (method === 'PATCH') { couriers = merge(couriers, id, { ...body, ...('cashLimitSom' in body ? { effectiveCashLimitSom: body.cashLimitSom ?? settings.defaultCashLimitSom } : {}) }); return ok({ courier: c }); }
    if (seg[2] === 'password') return ok({ name: c.name, phone: c.phone, ...PASS });
    if (seg[2] === 'photo') { couriers = merge(couriers, id, { [seg[3] === 'driver' ? 'driverPhotoUrl' : 'vehiclePhotoUrl']: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#8ab"/></svg>')}` }); return ok(); }
    if (seg[2] === 'unblock') { couriers = merge(couriers, id, { blockedUntil: null }); return ok({ changed: true }); }
    if (seg[2] === 'strikes') {
      const mine = strikes.filter(x => x.courierId === id), n = mine.filter(x => x.active).length;
      if (get) return ok({ strikes: mine, activeStrikes: n, blockedUntil: c.blockedUntil, blocked: c.blockedUntil !== null });
      strikes = [{ id: `s${++serial}`, courierId: id, kind: String(body.kind), label: '', note: body.note as string | null, deliveryId: null, orderCode: null, createdBy: 'admin', createdAt: ago(0), revokedAt: null, active: true }, ...strikes];
      couriers = merge(couriers, id, { activeStrikes: n + 1, ...(n + 1 >= 2 ? { blockedUntil: n + 1 >= 3 ? '2100-01-01T00:00:00Z' : new Date(Date.now() + 86_400_000).toISOString() } : {}) });
      return ok({ created: true, activeStrikes: n + 1, level: n + 1, blockedUntil: null });
    }
  }
  if (seg[0] === 'courier-strikes') { const s = strikes.find(x => x.id === seg[1])!; strikes = merge(strikes, s.id, { revokedAt: ago(0), active: false }); couriers = merge(couriers, s.courierId, { activeStrikes: strikes.filter(x => x.courierId === s.courierId && x.active).length }); return ok({ changed: true }); }
  if (seg[0] === 'courier-deliveries') {
    if (!seg[1]) return ok({ deliveries, testOrdersEnabled: false });
    const d = deliveries.find(x => x.id === seg[1])!, c = couriers.find(x => x.id === body.courierId);
    if (seg[2] === 'assign') { if (!c) return no(404, 'COURIER_NOT_FOUND'); deliveries = merge(deliveries, d.id, { status: 'ASSIGNED', assignedAt: ago(0), courier: { id: c.id, name: c.name, phone: c.phone } }); return ok({ changed: true, courierName: c.name, orderCode: d.orderCode }); }
    if (seg[2] === 'lost') { deliveries = merge(deliveries, d.id, body.redispatch ? { status: 'SEARCHING', courier: null } : { status: 'LOST', lostAt: ago(0), lostDebtSom: body.debtSom }); return ok({ changed: true, outcome: 'LOST', orderCode: d.orderCode, courierName: d.courier?.name, redispatched: body.redispatch }); }
  }
  if (p === '/courier-stats') return ok(stats(Number(new URLSearchParams(query).get('days') ?? 30)));
  if (p === '/courier-settings') { if (!get) settings = { ...settings, ...body }; return ok({ settings, changed: true }); }
  if (p === '/courier-settings/platform-cards') return ok({ switched: ['Turon'], alreadyOn: 5, skipped: [] });
  if (p === '/km-tariff') { if (!get) tariff = { ...tariff, ...body }; return ok({ tariff, changed: true }); }
  if (p === '/delivery-surge') {
    if (!get) { const s = body.surge as { percent: number; reason: string; term: string } | null; surge = s && { ...s, since: ago(0), until: s.term === 'MANUAL' ? null : new Date(Date.now() + 3 * 3_600_000).toISOString() }; }
    return ok({ surge, serverNow: ago(0) });
  }
  if (seg[0] === 'courier-zones') {
    if (seg[1] === 'quote') { const u = new URLSearchParams(query), far = Number(u.get('lng')) < 65.653; return ok(far ? { quote: { ok: true, priceSom: 27_000, dsShareSom: 3_000, courierSom: 24_000 }, roadM: 6_100, inside: false } : { quote: { ok: true, priceSom: 10_000, dsShareSom: 1_000, courierSom: 9_000 }, roadM: 1_240, inside: true }); }
    if (get) return ok({ zones, prices: [], overlaps: [] });
    if (!seg[1]) { const z: Zone = { id: `z${++serial}`, name: String(body.name), isActive: true, polygon: body.points as Zone['polygon'], updatedAt: ago(0) }; zones = [...zones, z]; return { status: 201, body: { zone: z } }; }
    zones = merge(zones, seg[1], { ...body, ...(body.points ? { polygon: body.points } : {}) });
    return ok({ zone: zones.find(z => z.id === seg[1]) });
  }
  if (seg[0] === 'courier-points' && seg[1]) { points.set(seg[1], body && 'lat' in body ? (body as { lat: number; lng: number }) : null); return ok({ restaurant: { id: seg[1] } }); }
  if (seg[0] === 'restaurants') {
    const id = seg[1], r = shops.find(x => x.id === id);
    if (!id) { if (get) return ok({ restaurants: EMPTY ? [] : shops }); const slug = `yangi-${++serial}`; shops = [...shops, { ...shops[0]!, id: slug, slug, name: String(body.name), address: String(body.pickupAddress), phone: (body.pickupPhone as string) || null, phone2: null, enabledCards: 0, hasFinancePin: false, staffLinked: false, isPaused: false, isActive: true }]; return { status: 201, body: { slug, name: body.name, ...PASS } }; }
    if (!r) return no(404, 'RESTAURANT_NOT_FOUND');
    if (seg[2] === 'active') { shops = merge(shops, id, { isActive: body.active }); return ok({ result: 'CHANGED', signedOut: 2 }); }
    if (seg[2] === 'pause') { shops = merge(shops, id, body.paused ? { isPaused: true, pauseReason: body.reason, pausedUntil: body.openDay ? `${String(body.openDay)}T05:00:00Z` : null } : { isPaused: false, pauseReason: null, pausedUntil: null }); return ok({ result: 'CHANGED', pausedUntil: null, waitingOrders: body.paused && id === 'tengsiz' ? 1 : 0 }); }
    if (seg[2] === 'contact') { shops = merge(shops, id, { address: body.pickupAddress, phone: body.pickupPhone || null, ...('pickupPhone2' in body ? { phone2: body.pickupPhone2 || null } : {}) }); return ok({ result: 'CHANGED' }); }
    if (seg[2] === 'password') { shops = merge(shops, id, { hasPassword: true }); return ok({ slug: r.slug, name: r.name, ...PASS }); }
    if (seg[2] === 'finance-pin') { shops = merge(shops, id, { hasFinancePin: true }); return ok({ name: r.name, pin: '000000' }); }
    if (seg[2] === 'staff') { if (String(body.telegramId).startsWith('999')) return no(409, 'TELEGRAM_TAKEN'); shops = merge(shops, id, { staffLinked: true }); return ok({ result: 'CHANGED' }); }
    if (seg[2] === 'image') return ok({ version: 2 });
    if (seg[2] === 'removal') return ok({ plan: id === 'turon' ? { result: 'BLOCKED', reason: 'OPEN_ORDERS', count: 2 } : { result: id.startsWith('yangi') ? 'DELETE' : 'ARCHIVE', name: r.name, orders: 48, dueSom: 0 } });
    if (seg[2] === 'remove') { shops = shops.filter(x => x.id !== id); return ok({ result: 'ARCHIVED' }); }
  }
  if (p === '/ratings') return ok({ restaurants: EMPTY ? [] : SHOP.slice(0, 5).map(([slug, name], i) => ({ name, slug, count: 24 - i * 5, avg: 4.8 - i * 0.3, last30: { count: 9 - i, avg: 4.7 - i * 0.35 }, score: 4.6 - i * 0.2 })), lowRecent: EMPTY ? [] : [{ restaurant: 'Şirin', stars: 2, reasons: ['COLD'], note: 'Sovib kelgan, kola yöq edi', at: ago(300) }, { restaurant: 'Turon', stars: 1, reasons: ['LATE', 'MISSING'], note: null, at: ago(2000) }], reasonLabels: { COLD: 'sovuq keldi', LATE: 'kech keldi', MISSING: 'nimadir yöq' } });
  if (seg[0] === 'taxi') {
    if (seg[1] === 'companies') {
      const c = companies.find(x => x.id === seg[2]);
      if (!seg[2]) { if (get) return ok({ companies }); companies = [...companies, { id: `x${++serial}`, name: String(body.name), isActive: true, login: 'yangi-taksi', operatorLinked: false, reachable: false }]; return { status: 201, body: { name: body.name, login: 'yangi-taksi', ...PASS } }; }
      if (seg[3] === 'password') { companies = merge(companies, c!.id, { login: c!.login ?? 'ekspress' }); return ok({ name: c!.name, login: c!.login ?? 'ekspress', ...PASS }); }
      if (seg[3] === 'removal') return ok({ plan: { result: 'ARCHIVE', orders: 31 } });
      if (seg[3] === 'remove') { companies = companies.filter(x => x !== c); return ok({ result: 'ARCHIVED' }); }
    }
    if (seg[1] === 'problems') {
      if (!seg[2]) return ok({ problems: problem?.open ? [{ id: problem.id, orderCode: problem.orderCode, restaurantName: problem.restaurantName, companyName: problem.companyName, status: problem.status, attemptNo: 2, updatedAt: ago(4) }] : [] });
      if (get) return problem ? ok(problem) : no(404, 'NOT_FOUND');
      problem = { ...problem!, open: false }; return ok({ action: body.action, companyName: 'Ekspress' });
    }
  }
  if (seg[0] === 'promo') {
    if (!seg[1]) return ok({ promotions: promos, banners: [...slides].sort((a, b) => a.position - b.position), restaurants: SHOP.map(([id, name]) => ({ id, name })) });
    const id = seg[2];
    if (seg[1] === 'promotions') {
      if (!id) { const r = SHOP.find(x => x[0] === body.restaurantId)!; promos = [...promos, { id: `a${++serial}`, title: String(body.title), isActive: false, maxFreePerOrder: null, restaurantId: r[0], restaurantName: r[1], productIds: [], dishes: [] }]; return { status: 201, body: { id: `a${serial}` } }; }
      if (seg[3] === 'dishes') return ok({ dishes: DISHES });
      if (method === 'DELETE') { promos = promos.filter(x => x.id !== id); return ok(); }
      const ids = body.productIds as string[] | undefined;
      promos = merge(promos, id, { ...body, ...(ids ? { dishes: DISHES.filter(d => ids.includes(d.id)) } : {}), ...('maxFreePerOrder' in body ? { maxFreePerOrder: body.maxFreePerOrder || null } : {}) }); return ok();
    }
    if (!id) { slides = [...slides, slide(`b${++serial}`, String(body.title), slides.length, { hasImage: false, imageVersion: null, isActive: false, live: false, restaurantId: (body.restaurantId as string) ?? null, restaurantName: SHOP.find(x => x[0] === body.restaurantId)?.[1] ?? null })]; return { status: 201, body: { id: `b${serial}` } }; }
    if (method === 'DELETE') { slides = slides.filter(x => x.id !== id); return ok(); }
    if (seg[3] === 'dishes') return ok({ dishes: DISHES });
    if (seg[3] === 'image') { slides = merge(slides, id, { hasImage: true, imageVersion: ++serial }); return ok({ version: serial }); }
    if (seg[3] === 'cutout') { slides = merge(slides, id, { cutoutVersion: ++serial }); return ok({ version: serial }); }
    if (body.isActive && !slides.find(x => x.id === id)?.hasImage) return no(409, 'BANNER_NO_IMAGE');
    slides = merge(slides, id, { ...body, ...('isActive' in body ? { live: body.isActive } : {}), ...('productId' in body ? { productName: DISHES.find(d => d.id === body.productId)?.name ?? null } : {}) }); return ok();
  }
  if (seg[0] === 'landmarks') {
    if (get) return ok({ landmarks, kinds: ['MARKET', 'MOSQUE', 'SCHOOL', 'KINDERGARTEN', 'PHARMACY', 'HOSPITAL', 'BANK', 'SHOP', 'CAFE', 'GAS_STATION', 'BUS_STOP', 'OFFICE', 'VILLAGE', 'RESIDENTIAL', 'JUNCTION', 'FACTORY', 'AUTO_SERVICE', 'SPORT', 'PARK', 'OTHER'], area: {} });
    if (!seg[1]) { const l = { id: `l${++serial}`, isActive: true, ...(body as unknown as Omit<Landmark, 'id' | 'isActive'>) }; landmarks = [...landmarks, l]; return { status: 201, body: { landmark: l } }; }
    landmarks = method === 'DELETE' ? landmarks.filter(x => x.id !== seg[1]) : merge(landmarks, seg[1], body); return ok();
  }
  if (seg[0] === 'settings') {
    if (!get) {
      if (seg[1] === 'payments') platform = { ...platform, payments: { ...platform.payments, open: Boolean(body.open) } };
      if (seg[1] === 'cash') platform = { ...platform, cash: { ...platform.cash, enabled: Boolean(body.enabled) } };
      if (seg[1] === 'cash-max') platform = { ...platform, cash: { ...platform.cash, maxOrderSom: Number(body.maxOrderSom) } };
      if (seg[1] === 'fee') platform = { ...platform, fee: { ...platform.fee, ...body, percentBp: Math.round(Number(body.percent ?? 0) * 100) } as Platform['fee'] };
      if (seg[1] === 'taxi-mode') platform = { ...platform, taxiMode: body.mode as 'READY' };
    }
    return ok(get ? platform : { result: 'CHANGED', settings: platform });
  }
  if (p === '/attention/quiet-hours') { quiet = body.off ? null : { from: String(body.from), to: String(body.to) }; return ok({ quiet, quietActive: false }); }
  return null;
}
