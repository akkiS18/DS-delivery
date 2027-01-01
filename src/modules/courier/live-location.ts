export interface LiveCourierPoint {
  lat: number;
  lng: number;
  heading: number | null;
  updatedAtMs: number;
  lastDbFlushMs: number;
}

export const LIVE_DB_FLUSH_MS = 25_000;
export const LIVE_STALE_MS = 3 * 60_000;

const liveMap = new Map<string, LiveCourierPoint>();

type Listener = (courierId: string, point: LiveCourierPoint) => void;
const listeners = new Set<Listener>();
/** Every accepted point, at once (live/routes.ts hands them to the open maps). */
export function onLiveLocation(tell: Listener): () => void {
  listeners.add(tell);
  return () => { listeners.delete(tell); };
}

/**
 * Stores a courier's latest GPS fix in Node RAM (~200 bytes/courier) and throttles PostgreSQL writes to once per 25 seconds
 * unless forced (duty toggle / delivery completion), eliminating ~85-90% of WAL churn during 5-second live customer tracking.
 */
export function recordLiveLocation(
  courierId: string,
  point: { lat: number; lng: number; heading?: number | null },
  nowMs = Date.now(),
  forceFlush = false,
): { shouldFlushDb: boolean; entry: LiveCourierPoint; accepted: boolean } {
  const prev = liveMap.get(courierId);
  // `nowMs` = when the point was measured: one that was late on the road never replaces a newer one.
  if (prev && nowMs < prev.updatedAtMs) return { shouldFlushDb: false, entry: prev, accepted: false };
  const heading = point.heading !== undefined ? point.heading : (prev?.heading ?? null);
  const shouldFlushDb = forceFlush || prev === undefined || nowMs - prev.lastDbFlushMs >= LIVE_DB_FLUSH_MS;
  const entry: LiveCourierPoint = {
    lat: point.lat,
    lng: point.lng,
    heading,
    updatedAtMs: nowMs,
    lastDbFlushMs: shouldFlushDb ? nowMs : prev.lastDbFlushMs,
  };
  liveMap.set(courierId, entry);
  for (const tell of listeners) tell(courierId, entry);
  return { shouldFlushDb, entry, accepted: true };
}

/** Returns fresh in-memory courier coordinates (null if missing or older than LIVE_STALE_MS). */
export function getLiveLocation(
  courierId: string,
  nowMs = Date.now(),
): { lat: number; lng: number; heading: number | null; updatedAt: string } | null {
  const entry = liveMap.get(courierId);
  if (!entry) return null;
  if (nowMs - entry.updatedAtMs > LIVE_STALE_MS) return null;
  return {
    lat: entry.lat,
    lng: entry.lng,
    heading: entry.heading,
    updatedAt: new Date(entry.updatedAtMs).toISOString(),
  };
}

export function clearLiveLocation(courierId: string): void {
  liveMap.delete(courierId);
}

/** Test hook. */
export function _resetLiveLocations(): void {
  liveMap.clear();
}
