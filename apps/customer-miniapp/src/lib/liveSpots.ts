import type { GlidePoint } from './glide';

/** The list of couriers is asked for every 5-10 s and is a little old when it comes; a point from the live line is newer for this long. */
export const LIVE_KEEP_MS = 12_000;

/** The last points heard over the live line, so that the slower list does not pull a courier back on the map. */
export class LiveSpots {
  private readonly spots = new Map<string, { at: GlidePoint; until: number }>();

  /** False for something that is not a point. */
  hear(id: unknown, lat: unknown, lng: unknown, nowMs: number): boolean {
    if (typeof id !== 'string' || typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    this.spots.set(id, { at: { lat, lng }, until: nowMs + LIVE_KEEP_MS });
    return true;
  }
  /** Where to draw him: what the live line said, otherwise [listed]. */
  pick(id: string, listed: GlidePoint, nowMs: number): GlidePoint {
    const s = this.spots.get(id);
    if (!s) return listed;
    if (nowMs < s.until) return s.at;
    this.spots.delete(id);
    return listed;
  }
}
