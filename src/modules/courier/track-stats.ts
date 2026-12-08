import { distanceMeters, isValidPoint, type LatLng } from './geo.js';

/**
 * DS Kuryer K8: pure route statistics of one delivery (no database). The courier app records GPS points only while it has an active
 * delivery; the server keeps raw points 30 days, and this summary (distances, times, speeds, simplified route) stays with the delivery.
 */
export interface TrackPoint {
  lat: number;
  lng: number;
  accuracyM: number | null;
  speedMps: number | null;
  mock: boolean;
  atMs: number;
}

/** Points worse than this are ignored for distance and route (a phone indoors may report a fix 300 m off). */
export const MAX_ACCURACY_M = 80;
/** Faster than this between two fixes is a GPS jump, not driving. */
export const MAX_PLAUSIBLE_KMH = 160;
/** Route simplification tolerance and size cap of one encoded route. */
export const ROUTE_TOLERANCE_M = 15;
export const ROUTE_MAX_POINTS = 400;
/** Upload limits: one batch, and how old / how far in the future (phone clock) a point may be. */
export const TRACK_BATCH_MAX = 500;
export const TRACK_MAX_AGE_MS = 24 * 3_600_000;
export const TRACK_MAX_FUTURE_MS = 2 * 60_000;

const ll = (p: TrackPoint): LatLng => [p.lat, p.lng];

/** Sorted by time, one point per millisecond, valid coordinates only. */
export function sortTrack(points: readonly TrackPoint[]): TrackPoint[] {
  const seen = new Set<number>();
  return points
    .filter(p => Number.isFinite(p.atMs) && isValidPoint(p.lat, p.lng))
    .sort((a, b) => a.atMs - b.atMs)
    .filter(p => (seen.has(p.atMs) ? false : (seen.add(p.atMs), true)));
}

/** Drops inaccurate points and GPS jumps (a point that would need > 160 km/h from the last kept one). Input must be sorted. */
export function cleanTrack(sorted: readonly TrackPoint[]): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (const p of sorted) {
    if (p.accuracyM !== null && p.accuracyM > MAX_ACCURACY_M) continue;
    const prev = out[out.length - 1];
    if (prev) {
      const sec = (p.atMs - prev.atMs) / 1000;
      if (sec <= 0) continue;
      const kmh = (distanceMeters(ll(prev), ll(p)) / sec) * 3.6;
      if (kmh > MAX_PLAUSIBLE_KMH) continue;
    }
    out.push(p);
  }
  return out;
}

export function pathLengthM(points: readonly TrackPoint[]): number {
  let m = 0;
  for (let i = 1; i < points.length; i++) m += distanceMeters(ll(points[i - 1]), ll(points[i]));
  return m;
}

/** Longest time without a recorded point inside [fromMs, toMs], counting the edges (phone off before the first point). */
export function maxGapSec(sortedRaw: readonly TrackPoint[], fromMs: number, toMs: number): number {
  if (toMs <= fromMs) return 0;
  let prev = fromMs;
  let gap = 0;
  for (const p of sortedRaw) {
    if (p.atMs < fromMs || p.atMs > toMs) continue;
    gap = Math.max(gap, p.atMs - prev);
    prev = p.atMs;
  }
  gap = Math.max(gap, toMs - prev);
  return Math.round(gap / 1000);
}

/** Highest believable speed: the phone's own speed when it reports one, otherwise between fixes at least 10 s apart. */
export function maxSpeedKmh(clean: readonly TrackPoint[]): number | null {
  let best: number | null = null;
  for (const p of clean) {
    if (p.speedMps === null || !Number.isFinite(p.speedMps)) continue;
    const kmh = p.speedMps * 3.6;
    if (kmh <= MAX_PLAUSIBLE_KMH) best = Math.max(best ?? 0, kmh);
  }
  if (best !== null) return round1(best);
  for (let i = 1; i < clean.length; i++) {
    const sec = (clean[i].atMs - clean[i - 1].atMs) / 1000;
    if (sec < 10) continue;
    const kmh = (distanceMeters(ll(clean[i - 1]), ll(clean[i])) / sec) * 3.6;
    best = Math.max(best ?? 0, kmh);
  }
  return best === null ? null : round1(best);
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Douglas-Peucker on a local flat projection (good enough inside a city). */
export function simplifyRoute(points: readonly LatLng[], toleranceM = ROUTE_TOLERANCE_M): LatLng[] {
  if (points.length <= 2) return points.slice();
  const lat0 = (points[0][0] * Math.PI) / 180;
  const xy = points.map(([lat, lng]) => [lng * 111_320 * Math.cos(lat0), lat * 110_540] as const);
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let far = -1;
    let farD = 0;
    const [ax, ay] = xy[a];
    const [bx, by] = xy[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = xy[i];
      let d: number;
      if (len2 === 0) d = Math.hypot(px - ax, py - ay);
      else {
        const tt = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
        d = Math.hypot(px - (ax + tt * dx), py - (ay + tt * dy));
      }
      if (d > farD) { farD = d; far = i; }
    }
    if (far >= 0 && farD > toleranceM) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/** Google encoded polyline, precision 5 (the format every map library reads). */
export function encodePolyline(points: readonly LatLng[]): string {
  let out = '';
  let pLat = 0;
  let pLng = 0;
  const enc = (v: number): void => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    while (n >= 0x20) {
      out += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
      n >>= 5;
    }
    out += String.fromCharCode(n + 63);
  };
  for (const [lat, lng] of points) {
    const iLat = Math.round(lat * 1e5);
    const iLng = Math.round(lng * 1e5);
    enc(iLat - pLat);
    enc(iLng - pLng);
    pLat = iLat;
    pLng = iLng;
  }
  return out;
}

export function decodePolyline(s: string): LatLng[] {
  const out: LatLng[] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  const dec = (): number => {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      b = s.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && i < s.length);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < s.length) {
    lat += dec();
    lng += dec();
    out.push([lat / 1e5, lng / 1e5]);
  }
  return out;
}

function routeOf(clean: readonly TrackPoint[]): string | null {
  if (clean.length < 2) return null;
  let pts = simplifyRoute(clean.map(ll));
  let tol = ROUTE_TOLERANCE_M;
  while (pts.length > ROUTE_MAX_POINTS && tol < 2000) {
    tol *= 2;
    pts = simplifyRoute(clean.map(ll), tol);
  }
  return encodePolyline(pts);
}

export interface DeliveryTrackSummary {
  toRestaurantDistanceM: number | null;
  toCustomerDistanceM: number | null;
  toRestaurantSec: number | null;
  toCustomerSec: number | null;
  avgSpeedKmh: number | null;
  maxSpeedKmh: number | null;
  maxGapSec: number | null;
  trackPoints: number;
  mockPoints: number;
  toRestaurantRoute: string | null;
  toCustomerRoute: string | null;
}

/**
 * Summary of one delivery from its GPS points.
 *  - "to restaurant" = from the assignment ("Olaman") to "Taomni oldim";
 *  - "to customer" = from "Taomni oldim" to the end ("Yetkazildi", "Mijoz olmadi" or the moment the admin marked the courier lost).
 * Times come from the button presses (exact); distances and the route come from the points (null with fewer than 2 good points).
 * toCustomerSec is null for a lost delivery: the food never arrived, so it must not enter delivery-time statistics.
 */
export function summarizeDeliveryTrack(input: {
  points: readonly TrackPoint[];
  assignedAt: Date | null;
  pickedUpAt: Date | null;
  endAt: Date | null;
  completed: boolean;
}): DeliveryTrackSummary {
  const raw = sortTrack(input.points);
  const a = input.assignedAt?.getTime() ?? null;
  const p = input.pickedUpAt?.getTime() ?? null;
  const e = input.endAt?.getTime() ?? null;
  const within = (from: number | null, to: number | null): TrackPoint[] =>
    from === null || to === null || to < from ? [] : raw.filter(x => x.atMs >= from && x.atMs <= to);

  const leg1Raw = within(a, p);
  const leg2Raw = within(p, e);
  const leg1 = cleanTrack(leg1Raw);
  const leg2 = cleanTrack(leg2Raw);
  const allRaw = within(a, e ?? p);
  const allClean = cleanTrack(allRaw);

  const toRestaurantSec = a !== null && p !== null && p >= a ? Math.round((p - a) / 1000) : null;
  const toCustomerSec = input.completed && p !== null && e !== null && e >= p ? Math.round((e - p) / 1000) : null;
  const toRestaurantDistanceM = leg1.length >= 2 ? Math.round(pathLengthM(leg1)) : null;
  const toCustomerDistanceM = leg2.length >= 2 ? Math.round(pathLengthM(leg2)) : null;
  const avgSpeedKmh = toCustomerDistanceM !== null && toCustomerSec && toCustomerSec > 0
    ? round1((toCustomerDistanceM / toCustomerSec) * 3.6)
    : null;
  const end = e ?? p;
  return {
    toRestaurantDistanceM,
    toCustomerDistanceM,
    toRestaurantSec,
    toCustomerSec,
    avgSpeedKmh,
    maxSpeedKmh: maxSpeedKmh(allClean),
    maxGapSec: a !== null && end !== null ? maxGapSec(raw, a, end) : null,
    trackPoints: allRaw.length,
    mockPoints: allRaw.filter(x => x.mock).length,
    toRestaurantRoute: routeOf(leg1),
    toCustomerRoute: routeOf(leg2),
  };
}

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = xs.slice().sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

export interface StatsRow {
  fromZoneId: string | null;
  toZoneId: string | null;
  transport: string | null;
  toRestaurantSec: number | null;
  toCustomerSec: number | null;
  toCustomerDistanceM: number | null;
  avgSpeedKmh: number | null;
}

export interface StatsGroup {
  fromZoneId: string | null;
  toZoneId: string | null;
  transport: string | null;
  deliveries: number;
  medianToRestaurantMin: number | null;
  medianToCustomerMin: number | null;
  medianDistanceM: number | null;
  medianSpeedKmh: number | null;
}

/** Groups completed deliveries by zone pair and transport: the base for an honest delivery-time estimate later. */
export function groupDeliveryStats(rows: readonly StatsRow[]): StatsGroup[] {
  const groups = new Map<string, StatsRow[]>();
  for (const r of rows) {
    const k = `${r.fromZoneId ?? '-'}|${r.toZoneId ?? '-'}|${r.transport ?? '-'}`;
    const g = groups.get(k);
    if (g) g.push(r); else groups.set(k, [r]);
  }
  const min = (sec: number | null): number | null => (sec === null ? null : Math.round(sec / 6) / 10);
  const out: StatsGroup[] = [];
  for (const g of groups.values()) {
    const nums = (key: 'toRestaurantSec' | 'toCustomerSec' | 'toCustomerDistanceM' | 'avgSpeedKmh'): number[] =>
      g.map(r => r[key]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    out.push({
      fromZoneId: g[0].fromZoneId,
      toZoneId: g[0].toZoneId,
      transport: g[0].transport,
      deliveries: g.length,
      medianToRestaurantMin: min(median(nums('toRestaurantSec'))),
      medianToCustomerMin: min(median(nums('toCustomerSec'))),
      medianDistanceM: median(nums('toCustomerDistanceM')),
      medianSpeedKmh: (() => { const m = median(nums('avgSpeedKmh').map(v => Math.round(v * 10))); return m === null ? null : m / 10; })(),
    });
  }
  return out.sort((x, y) => y.deliveries - x.deliveries);
}
