/** Pure parsing of the data the DS Admin app pushes to the couriers map page (testable without a browser). */
import { insideBounds } from '../lib/mapConfig';

export type CourierMapState = 'DELIVERING' | 'ONLINE' | 'GPS_STALE' | 'OFF' | 'BLOCKED';
export interface MapCourier { id: string; name: string; state: CourierMapState; lat: number; lng: number; ageSec: number; orders: number }
export interface MapZone { name: string; polygon: Array<[number, number]> }
export interface BoardInput { couriers: MapCourier[]; zones: MapZone[] }

const STATES: readonly CourierMapState[] = ['DELIVERING', 'ONLINE', 'GPS_STALE', 'OFF', 'BLOCKED'];
/** A fix older than this is drawn faded (amber): the courier may have moved since. */
export const STALE_SEC = 180;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Bad JSON -> null; bad items are skipped (never a broken map because of one courier). */
export function parseBoard(json: string): BoardInput | null {
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { couriers?: unknown; zones?: unknown };
  const couriers: MapCourier[] = [];
  for (const c of Array.isArray(r.couriers) ? r.couriers.slice(0, 500) : []) {
    const o = c as Record<string, unknown>;
    const lat = num(o.lat), lng = num(o.lng);
    if (typeof o.id !== 'string' || typeof o.name !== 'string' || lat === null || lng === null || !insideBounds({ lat, lng })) continue;
    const state = STATES.includes(o.state as CourierMapState) ? (o.state as CourierMapState) : 'ONLINE';
    couriers.push({ id: o.id, name: o.name.slice(0, 60), state, lat, lng, ageSec: Math.max(0, num(o.ageSec) ?? 0), orders: Math.max(0, Math.floor(num(o.orders) ?? 0)) });
  }
  const zones: MapZone[] = [];
  for (const z of Array.isArray(r.zones) ? r.zones.slice(0, 100) : []) {
    const o = z as Record<string, unknown>;
    if (typeof o.name !== 'string' || !Array.isArray(o.polygon)) continue;
    const poly = (o.polygon as unknown[]).filter((p): p is [number, number] => Array.isArray(p) && num(p[0]) !== null && num(p[1]) !== null);
    if (poly.length >= 3) zones.push({ name: o.name.slice(0, 60), polygon: poly });
  }
  return { couriers, zones };
}

export const isStale = (c: MapCourier): boolean => c.ageSec > STALE_SEC;

/** "Aziz • 2 ta" for a courier carrying orders, just the name otherwise. */
export const markerLabel = (c: MapCourier): string => (c.orders > 0 ? `${c.name} • ${c.orders} ta` : c.name);
