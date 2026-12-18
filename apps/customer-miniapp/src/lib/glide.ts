/**
 * Smooth movement of a courier between two GPS points (courier and admin maps, owner 2026-12-13: "Uber, Yandex Eats kabi").
 * Pure maths without a map or DOM, so it is testable: the pages ask where the courier is now and draw it.
 */

export interface GlidePoint { lat: number; lng: number }

/** A move this long is not a drive between two fixes (GPS came back, the app slept): the courier is put there at once. */
export const SNAP_M = 500;
/** A standing phone "walks" 1-3 m around its place: such a move is not drawn. */
export const JITTER_M = 3;
/** Shorter than this is too close to say where the courier is heading. */
const HEADING_MIN_M = 8;

export function metersBetween(a: GlidePoint, b: GlidePoint): number {
  const perDeg = 111_195;
  return Math.hypot((b.lat - a.lat) * perDeg, (b.lng - a.lng) * perDeg * Math.cos((a.lat * Math.PI) / 180));
}

/** Compass direction from a to b, 0 = north, 90 = east. */
export function headingBetween(a: GlidePoint, b: GlidePoint): number {
  const dx = (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180);
  return ((Math.atan2(dx, b.lat - a.lat) * 180) / Math.PI + 360) % 360;
}

/** The same direction as [to], written so that turning to it from [from] goes the short way (350 -> 10 turns 20 degrees, not 340). */
export function nearestAngle(from: number, to: number): number {
  return from + ((((to - from) % 360) + 540) % 360) - 180;
}

export class Glider {
  private from: GlidePoint;
  private to: GlidePoint;
  private startMs: number;
  private durationMs = 0;
  private lastFixMs: number;
  private angleFrom: number | null = null;
  private angleTo: number | null = null;
  private angleStartMs = 0;
  private headingBase: GlidePoint;

  /** [minMs, maxMs]: how long one move may be drawn; in between it lasts as long as the time since the last point, so the courier never stops half-way. */
  constructor(start: GlidePoint, nowMs: number, private readonly minMs: number, private readonly maxMs: number, heading: number | null = null) {
    this.from = start;
    this.to = start;
    this.headingBase = start;
    this.startMs = nowMs;
    this.lastFixMs = nowMs;
    this.angleFrom = heading;
    this.angleTo = heading;
  }

  /** A new point from GPS. Without a heading from the phone (it stands still) the last one stays, or comes from the move itself. */
  push(next: GlidePoint, heading: number | null, nowMs: number): void {
    const gap = nowMs - this.lastFixMs;
    const moved = metersBetween(this.to, next);
    if (moved >= JITTER_M) {
      this.lastFixMs = nowMs;
      this.from = moved > SNAP_M ? next : this.position(nowMs);
      this.to = next;
      this.startMs = nowMs;
      this.durationMs = moved > SNAP_M ? 0 : Math.min(this.maxMs, Math.max(this.minMs, gap));
    }
    let angle = heading;
    if (metersBetween(this.headingBase, next) >= HEADING_MIN_M) {
      angle ??= headingBetween(this.headingBase, next);
      this.headingBase = next;
    }
    if (angle !== null && angle !== this.angleTo) {
      const now = this.angle(nowMs);
      this.angleFrom = now ?? angle;
      this.angleTo = now === null ? angle : nearestAngle(now, angle);
      this.angleStartMs = nowMs;
    }
  }

  position(nowMs: number): GlidePoint {
    const p = this.durationMs <= 0 ? 1 : Math.min(1, Math.max(0, (nowMs - this.startMs) / this.durationMs));
    return { lat: this.from.lat + (this.to.lat - this.from.lat) * p, lng: this.from.lng + (this.to.lng - this.from.lng) * p };
  }

  /** null until the direction is known: an arrow to the north would be a lie. */
  angle(nowMs: number): number | null {
    if (this.angleTo === null || this.angleFrom === null) return null;
    const p = Math.min(1, Math.max(0, (nowMs - this.angleStartMs) / TURN_MS));
    return this.angleFrom + (this.angleTo - this.angleFrom) * p;
  }

  done(nowMs: number): boolean {
    return nowMs - this.startMs >= this.durationMs && nowMs - this.angleStartMs >= TURN_MS;
  }
}

const TURN_MS = 350;
