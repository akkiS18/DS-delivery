import { distanceMeters } from '../courier/geo.js';

/**
 * How far a person really walks between two points: along the streets and footpaths of the map, never through buildings or across the railway
 * (owner 2026-12-12). Pure: the graph comes from walking-map.ts. The search stops at `limit`, so a checkout costs only the streets around it.
 */
export interface RoadGraph {
  /** Flat [lat0, lng0, lat1, lng1, ...] */
  nodes: number[];
  /** Flat [from, to, metres, flags, ...], one row per direction. */
  edges: number[];
}
export interface Point { lat: number; lng: number }

const FLAG_FOOT = 4;
const CELL = 0.002; // about 170-220 m
/** A pin further than this from every street cannot be judged (an unmapped yard): the way out is unknown. */
export const MAX_OFF_ROAD_M = 75;
/** A building on a corner may open to either street: streets almost as close as the nearest one count too. */
const NEAREST_SLACK_M = 10;

interface Segment { a: number; b: number; m: number }
interface Snap { seg: number; t: number; off: number }

export class WalkingMap {
  private readonly nodes: number[];
  private readonly near: Array<Array<{ to: number; m: number }>> = [];
  private readonly segments: Segment[] = [];
  private readonly cells = new Map<string, number[]>();

  constructor(graph: RoadGraph) {
    this.nodes = graph.nodes;
    const count = graph.nodes.length / 2;
    for (let i = 0; i < count; i++) this.near.push([]);
    const seen = new Set<number>();
    for (let i = 0; i + 3 < graph.edges.length; i += 4) {
      const from = graph.edges[i]!, to = graph.edges[i + 1]!, m = graph.edges[i + 2]!;
      if ((graph.edges[i + 3]! & FLAG_FOOT) === 0 || from === to || from < 0 || to < 0 || from >= count || to >= count) continue;
      // On foot every street works both ways; the two rows of a two-way street are one segment.
      const a = Math.min(from, to), b = Math.max(from, to);
      const key = a * count + b;
      if (seen.has(key)) continue;
      seen.add(key);
      const at = this.segments.push({ a, b, m }) - 1;
      this.near[a]!.push({ to: b, m });
      this.near[b]!.push({ to: a, m });
      const [pa, pb] = [this.point(a), this.point(b)];
      for (let y = cell(Math.min(pa.lat, pb.lat)); y <= cell(Math.max(pa.lat, pb.lat)); y++) {
        for (let x = cell(Math.min(pa.lng, pb.lng)); x <= cell(Math.max(pa.lng, pb.lng)); x++) {
          const k = `${y}:${x}`;
          const list = this.cells.get(k);
          if (list) list.push(at); else this.cells.set(k, [at]);
        }
      }
    }
  }

  private point(i: number): Point { return { lat: this.nodes[i * 2]!, lng: this.nodes[i * 2 + 1]! }; }

  /** The street(s) a person at `p` steps out to. */
  private snap(p: Point): Snap[] {
    const found = new Map<number, Snap>();
    for (let y = cell(p.lat) - 1; y <= cell(p.lat) + 1; y++) {
      for (let x = cell(p.lng) - 1; x <= cell(p.lng) + 1; x++) {
        for (const seg of this.cells.get(`${y}:${x}`) ?? []) {
          if (found.has(seg)) continue;
          const s = this.segments[seg]!;
          const { t, off } = project(p, this.point(s.a), this.point(s.b));
          if (off <= MAX_OFF_ROAD_M) found.set(seg, { seg, t, off });
        }
      }
    }
    const all = [...found.values()];
    const best = Math.min(...all.map(s => s.off));
    return all.filter(s => s.off <= best + NEAREST_SLACK_M);
  }

  /** Metres on foot from `from` to `to`, the steps from each pin to its street included; null when it is more than `limit` or cannot be known. */
  distance(from: Point, to: Point, limit: number): number | null {
    if (distanceMeters([from.lat, from.lng], [to.lat, to.lng]) > limit) return null; // a street is never shorter than the straight line
    const starts = this.snap(from), ends = this.snap(to);
    let best = Infinity;
    const cost = new Map<number, number>();
    const offer = (node: number, m: number): void => { if (m <= limit && m < (cost.get(node) ?? Infinity)) cost.set(node, m); };
    for (const s of starts) {
      const seg = this.segments[s.seg]!;
      offer(seg.a, s.off + s.t * seg.m);
      offer(seg.b, s.off + (1 - s.t) * seg.m);
      for (const e of ends) if (e.seg === s.seg) best = Math.min(best, s.off + Math.abs(e.t - s.t) * seg.m + e.off);
    }
    const done = new Map<number, number>();
    for (;;) { // the streets within `limit` metres are a few dozen junctions: a plain scan is enough
      let node = -1, at = Infinity;
      for (const [n, m] of cost) if (m < at) { node = n; at = m; }
      if (node < 0 || at >= best) break;
      cost.delete(node);
      done.set(node, at);
      for (const e of ends) {
        const seg = this.segments[e.seg]!;
        if (seg.a === node) best = Math.min(best, at + e.t * seg.m + e.off);
        if (seg.b === node) best = Math.min(best, at + (1 - e.t) * seg.m + e.off);
      }
      for (const n of this.near[node]!) if (!done.has(n.to)) offer(n.to, at + n.m);
    }
    return best <= limit ? best : null;
  }
}

const cell = (deg: number): number => Math.floor(deg / CELL);

/** The closest place on the segment a-b: t = 0 at a, 1 at b; off = metres from p to it. Flat plane, exact enough at street scale. */
function project(p: Point, a: Point, b: Point): { t: number; off: number } {
  const my = 111_195, mx = my * Math.cos((p.lat * Math.PI) / 180);
  const bx = (b.lng - a.lng) * mx, by = (b.lat - a.lat) * my;
  const px = (p.lng - a.lng) * mx, py = (p.lat - a.lat) * my;
  const len = bx * bx + by * by;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len));
  return { t, off: Math.hypot(px - t * bx, py - t * by) };
}
