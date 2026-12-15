import { distanceMeters } from '../courier/geo.js';
import { roadGraph } from './walking-map.js';
import type { Point, RoadGraph } from './walking.js';

/**
 * How far a car really goes from the restaurant to the customer: along the streets open to cars, one-way streets in their direction, over the real
 * railway crossing (owner 2026-12-15: the taxi operator and the courier see this next to the address). Same road file and same road preference as
 * the courier's own map (apps/customer-miniapp/src/courier-route/router.ts), so both show the same way.
 */
const FLAG_MOTOR = 1;
/** Main roads first, as a driver chooses: a shortcut over a field track costs more than its length. Index = road class in the file. */
const CLASS_WEIGHT = [1, 1.15, 1.35, 1.65, 2.2];
const CELL = 0.01; // about 1 km
/** A pin further than this from every car road cannot be measured honestly. */
export const MAX_OFF_ROAD_M = 700;
const CANDIDATES = 4;

interface Segment { a: number; b: number; m: number; weight: number; forward: boolean; back: boolean }
interface Snap { seg: Segment; t: number; off: number }

export class DrivingMap {
  private readonly out: Array<Array<{ to: number; m: number; cost: number }>> = [];
  private readonly cells = new Map<string, Segment[]>();

  constructor(private readonly graph: RoadGraph) {
    const count = graph.nodes.length / 2;
    for (let i = 0; i < count; i++) this.out.push([]);
    const known = new Map<number, Segment>();
    for (let i = 0; i + 3 < graph.edges.length; i += 4) {
      const from = graph.edges[i]!, to = graph.edges[i + 1]!, m = graph.edges[i + 2]!, flags = graph.edges[i + 3]!;
      if ((flags & FLAG_MOTOR) === 0 || from === to || from < 0 || to < 0 || from >= count || to >= count) continue;
      const weight = CLASS_WEIGHT[Math.min(4, flags >> 3)]!;
      this.out[from]!.push({ to, m, cost: m * weight });
      const a = Math.min(from, to), b = Math.max(from, to), key = a * count + b;
      let seg = known.get(key);
      if (!seg) {
        seg = { a, b, m, weight, forward: false, back: false };
        known.set(key, seg);
        const pa = this.point(a), pb = this.point(b);
        for (let y = cell(Math.min(pa.lat, pb.lat)); y <= cell(Math.max(pa.lat, pb.lat)); y++) {
          for (let x = cell(Math.min(pa.lng, pb.lng)); x <= cell(Math.max(pa.lng, pb.lng)); x++) {
            const k = `${y}:${x}`;
            const list = this.cells.get(k);
            if (list) list.push(seg); else this.cells.set(k, [seg]);
          }
        }
      }
      if (from === a) seg.forward = true; else seg.back = true;
    }
  }

  private point(i: number): Point { return { lat: this.graph.nodes[i * 2]!, lng: this.graph.nodes[i * 2 + 1]! }; }

  /** The car roads nearest to `p`, nearest first. */
  private snap(p: Point): Snap[] {
    const found = new Map<Segment, Snap>();
    for (let y = cell(p.lat) - 1; y <= cell(p.lat) + 1; y++) {
      for (let x = cell(p.lng) - 1; x <= cell(p.lng) + 1; x++) {
        for (const seg of this.cells.get(`${y}:${x}`) ?? []) {
          if (found.has(seg)) continue;
          const at = project(p, this.point(seg.a), this.point(seg.b));
          if (at.off <= MAX_OFF_ROAD_M) found.set(seg, { seg, ...at });
        }
      }
    }
    const all = [...found.values()].sort((x, y) => x.off - y.off);
    return all.filter(s => s.off <= all[0]!.off + 150).slice(0, CANDIDATES);
  }

  /** Metres by car, the bit from each pin to its road included; null when there is no road there or no way between them on the map. */
  distance(from: Point, to: Point): number | null {
    const ends = this.snap(to);
    // Nearest road first on both sides; the next ones only when it leads nowhere (a yard road the map does not join to the town).
    for (const start of this.snap(from)) {
      for (const end of ends) {
        const m = this.between(start, end, to);
        if (m !== null) return Math.round(start.off + m + end.off);
      }
    }
    return null;
  }

  private between(s: Snap, e: Snap, goal: Point): number | null {
    if (s.seg === e.seg && (e.t >= s.t ? s.seg.forward : s.seg.back)) return Math.abs(e.t - s.t) * s.seg.m;
    const END = -1;
    const best = new Map<number, number>();
    const closed = new Set<number>();
    const heap = new Heap();
    const left = (node: number): number => {
      const p = this.point(node);
      return Math.max(0, distanceMeters([p.lat, p.lng], [goal.lat, goal.lng]) - e.off); // never more than what is really left, so the answer stays the best one
    };
    const offer = (node: number, cost: number, m: number): void => {
      if (closed.has(node) || cost >= (best.get(node) ?? Infinity)) return;
      best.set(node, cost);
      heap.push({ node, cost, m, rank: cost + (node === END ? 0 : left(node)) });
    };
    if (s.seg.forward) offer(s.seg.b, (1 - s.t) * s.seg.m * s.seg.weight, (1 - s.t) * s.seg.m);
    if (s.seg.back) offer(s.seg.a, s.t * s.seg.m * s.seg.weight, s.t * s.seg.m);
    for (let at = heap.pop(); at; at = heap.pop()) {
      if (at.node === END) return at.m;
      if (closed.has(at.node)) continue;
      closed.add(at.node);
      if (at.node === e.seg.a && e.seg.forward) offer(END, at.cost + e.t * e.seg.m * e.seg.weight, at.m + e.t * e.seg.m);
      if (at.node === e.seg.b && e.seg.back) offer(END, at.cost + (1 - e.t) * e.seg.m * e.seg.weight, at.m + (1 - e.t) * e.seg.m);
      for (const n of this.out[at.node]!) offer(n.to, at.cost + n.cost, at.m + n.m);
    }
    return null;
  }
}

const cell = (deg: number): number => Math.floor(deg / CELL);

/** The closest place on the segment a-b: t = 0 at a, 1 at b; off = metres from p to it. */
function project(p: Point, a: Point, b: Point): { t: number; off: number } {
  const my = 111_195, mx = my * Math.cos((p.lat * Math.PI) / 180);
  const bx = (b.lng - a.lng) * mx, by = (b.lat - a.lat) * my;
  const px = (p.lng - a.lng) * mx, py = (p.lat - a.lat) * my;
  const len = bx * bx + by * by;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len));
  return { t, off: Math.hypot(px - t * bx, py - t * by) };
}

interface Entry { node: number; cost: number; m: number; rank: number }
/** Smallest rank first. */
class Heap {
  private readonly items: Entry[] = [];
  push(e: Entry): void {
    let i = this.items.push(e) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.items[up]!.rank <= e.rank) break;
      this.items[i] = this.items[up]!;
      i = up;
    }
    this.items[i] = e;
  }
  pop(): Entry | undefined {
    const top = this.items[0], last = this.items.pop();
    if (!top || !last || top === last) return top;
    let i = 0;
    for (;;) {
      let next = i * 2 + 1;
      if (next >= this.items.length) break;
      if (next + 1 < this.items.length && this.items[next + 1]!.rank < this.items[next]!.rank) next++;
      if (this.items[next]!.rank >= last.rank) break;
      this.items[i] = this.items[next]!;
      i = next;
    }
    this.items[i] = last;
    return top;
  }
}

let loading: Promise<DrivingMap | null> | null = null;
const drivingMap = (): Promise<DrivingMap | null> => (loading ??= roadGraph().then(g => g && new DrivingMap(g)));

/** The apps ask for the same orders every few seconds; the points of an order do not change. */
const remembered = new Map<string, number | null>();
const REMEMBER = 2000;
type Maybe = number | null | undefined;

/** Metres by car between two points, or null when either is missing or the map cannot tell. Never throws: a distance must not hide an order. */
export async function drivingMeters(fromLat: Maybe, fromLng: Maybe, toLat: Maybe, toLng: Maybe): Promise<number | null> {
  if (fromLat == null || fromLng == null || toLat == null || toLng == null) return null;
  const key = `${fromLat},${fromLng},${toLat},${toLng}`;
  const known = remembered.get(key);
  if (known !== undefined) return known;
  try {
    const m = (await drivingMap())?.distance({ lat: fromLat, lng: fromLng }, { lat: toLat, lng: toLng }) ?? null;
    if (remembered.size >= REMEMBER) remembered.clear();
    remembered.set(key, m);
    return m;
  } catch (err) {
    console.error('[DRIVING MAP]', err instanceof Error ? err.message : err);
    return null;
  }
}

/** "850 m", "2.3 km". Metres in tens: the pin itself is not more exact. */
export const distanceText = (m: number): string => (m < 995 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);
