/**
 * Pure offline A* street router for DS Kuryer (zero DOM dependencies, testable in Node).
 * Coordinates in GeoJSON routes follow [lng, lat] order for MapLibre GL.
 */

export type TransportMode = 'CAR' | 'MOTO' | 'BIKE' | 'FOOT';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface RoadGraph {
  v: 1;
  bbox: [number, number, number, number];
  /** Flat [lat0, lng0, lat1, lng1, ...] */
  nodes: number[];
  /** Flat [fromIdx, toIdx, distM, flags, ...] */
  edges: number[];
}

export interface RouteResult {
  /** Road path in [lng, lat] order for MapLibre */
  coords: [number, number][];
  /** Dashed connector from courier/start to snapped road point when > 20 m off-road */
  lastMileStart?: [[number, number], [number, number]];
  /** Dashed connector from snapped road point to destination pin when > 20 m off-road */
  lastMileEnd?: [[number, number], [number, number]];
  distanceM: number;
  etaMin: number;
  fallbackStraight: boolean;
}

const FLAG_MOTOR = 1;
const FLAG_BIKE = 2;
const FLAG_FOOT = 4;

const MOTOR_TIER_WEIGHT = [1.0, 1.15, 1.35, 1.65, 2.2] as const;
const LIGHT_TIER_WEIGHT = [1.0, 1.0, 1.05, 1.15, 1.25] as const;

const SPEED_KMH: Record<TransportMode, number> = {
  CAR: 30,
  MOTO: 24,
  BIKE: 14,
  FOOT: 5,
};

const GRID_STEP = 0.01; // ~1.1 km cells
const LAST_MILE_THRESHOLD_M = 20;
const MAX_SNAP_RADIUS_M = 1800;

interface AdjEdge {
  to: number;
  distM: number;
  flags: number;
}

interface Segment {
  a: number;
  b: number;
  distM: number;
  flagsAB: number;
  flagsBA: number;
}

interface SnapHit {
  segIdx: number;
  t: number;
  proj: LatLng;
  snapDistM: number;
}

function modeBit(mode: TransportMode): number {
  switch (mode) {
    case 'CAR':
    case 'MOTO':
      return FLAG_MOTOR;
    case 'BIKE':
      return FLAG_BIKE;
    case 'FOOT':
      return FLAG_FOOT;
  }
}

function tierWeight(flags: number, mode: TransportMode): number {
  const tier = Math.min(4, (flags >> 3) & 7);
  return mode === 'CAR' || mode === 'MOTO' ? MOTOR_TIER_WEIGHT[tier]! : LIGHT_TIER_WEIGHT[tier]!;
}

export function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

function projectToSegment(
  pLat: number,
  pLng: number,
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
): { t: number; lat: number; lng: number; distM: number } {
  const cosLat = Math.cos(((aLat + bLat) * 0.5 * Math.PI) / 180);
  const mLat = 111_320;
  const mLng = 111_320 * cosLat;
  const dx = (bLng - aLng) * mLng;
  const dy = (bLat - aLat) * mLat;
  const px = (pLng - aLng) * mLng;
  const py = (pLat - aLat) * mLat;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq < 1e-6 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / lenSq));
  const lat = aLat + t * (bLat - aLat);
  const lng = aLng + t * (bLng - aLng);
  const distM = Math.hypot((pLng - lng) * mLng, (pLat - lat) * mLat);
  return { t, lat, lng, distM };
}

export function pointToPolylineDistanceM(pt: LatLng, coords: readonly [number, number][]): number {
  if (coords.length === 0) return Infinity;
  if (coords.length === 1) return haversineMeters(pt, { lat: coords[0]![1], lng: coords[0]![0] });
  let best = Infinity;
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i]!;
    const b = coords[i + 1]!;
    const d = projectToSegment(pt.lat, pt.lng, a[1], a[0], b[1], b[0]).distM;
    if (d < best) best = d;
  }
  return best;
}

export function remainingRouteDistanceM(pt: LatLng, coords: readonly [number, number][]): number {
  if (coords.length <= 1) {
    if (coords.length === 0) return 0;
    return haversineMeters(pt, { lat: coords[0]![1], lng: coords[0]![0] });
  }
  let bestSeg = 0;
  let bestDist = Infinity;
  let bestT = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i]!;
    const b = coords[i + 1]!;
    const p = projectToSegment(pt.lat, pt.lng, a[1], a[0], b[1], b[0]);
    if (p.distM < bestDist) {
      bestDist = p.distM;
      bestSeg = i;
      bestT = p.t;
    }
  }
  const a = coords[bestSeg]!;
  const b = coords[bestSeg + 1]!;
  const projPt: LatLng = { lat: a[1] + bestT * (b[1] - a[1]), lng: a[0] + bestT * (b[0] - a[0]) };
  let rem = haversineMeters(projPt, { lat: b[1], lng: b[0] });
  for (let i = bestSeg + 1; i < coords.length - 1; i++) {
    const c1 = coords[i]!;
    const c2 = coords[i + 1]!;
    rem += haversineMeters({ lat: c1[1], lng: c1[0] }, { lat: c2[1], lng: c2[0] });
  }
  return Math.round(rem);
}

export function estimateEtaMinutes(distanceM: number, mode: TransportMode): number {
  const kmh = SPEED_KMH[mode] ?? SPEED_KMH.MOTO;
  return Math.max(1, Math.round((distanceM / 1000 / kmh) * 60));
}

class MinHeap {
  private readonly ids: number[] = [];
  private readonly scores: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  push(id: number, f: number): void {
    let i = this.ids.length;
    this.ids.push(id);
    this.scores.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.scores[p]! <= f) break;
      this.ids[i] = this.ids[p]!;
      this.scores[i] = this.scores[p]!;
      i = p;
    }
    this.ids[i] = id;
    this.scores[i] = f;
  }

  pop(): { id: number; f: number } | null {
    const n = this.ids.length;
    if (n === 0) return null;
    const topId = this.ids[0]!;
    const topF = this.scores[0]!;
    const lastId = this.ids.pop()!;
    const lastF = this.scores.pop()!;
    if (n > 1) {
      let i = 0;
      const half = (n - 1) >> 1;
      while (i < half) {
        let child = (i << 1) + 1;
        const right = child + 1;
        if (right < n - 1 && this.scores[right]! < this.scores[child]!) {
          child = right;
        }
        if (lastF <= this.scores[child]!) break;
        this.ids[i] = this.ids[child]!;
        this.scores[i] = this.scores[child]!;
        i = child;
      }
      this.ids[i] = lastId;
      this.scores[i] = lastF;
    }
    return { id: topId, f: topF };
  }
}

export class RoadIndex {
  readonly nodeCount: number;
  private readonly nodes: Float64Array;
  private readonly adj: AdjEdge[][];
  private readonly segments: Segment[] = [];
  private readonly grid = new Map<string, number[]>();

  constructor(graph: RoadGraph) {
    this.nodeCount = Math.floor(graph.nodes.length / 2);
    this.nodes = Float64Array.from(graph.nodes);
    this.adj = Array.from({ length: this.nodeCount }, () => []);

    const segMap = new Map<string, number>();
    for (let i = 0; i < graph.edges.length; i += 4) {
      const u = graph.edges[i]!;
      const v = graph.edges[i + 1]!;
      const distM = graph.edges[i + 2]!;
      const flags = graph.edges[i + 3]!;
      if (u < 0 || v < 0 || u >= this.nodeCount || v >= this.nodeCount || u === v) continue;

      this.adj[u]!.push({ to: v, distM, flags });

      const a = u < v ? u : v;
      const b = u < v ? v : u;
      const key = `${a}:${b}`;
      let segIdx = segMap.get(key);
      if (segIdx === undefined) {
        segIdx = this.segments.length;
        segMap.set(key, segIdx);
        this.segments.push({ a, b, distM, flagsAB: 0, flagsBA: 0 });
      }
      const seg = this.segments[segIdx]!;
      if (u === a) seg.flagsAB |= flags;
      else seg.flagsBA |= flags;
    }

    for (let segIdx = 0; segIdx < this.segments.length; segIdx++) {
      const seg = this.segments[segIdx]!;
      const aLat = this.nodes[seg.a * 2]!;
      const aLng = this.nodes[seg.a * 2 + 1]!;
      const bLat = this.nodes[seg.b * 2]!;
      const bLng = this.nodes[seg.b * 2 + 1]!;
      const minCy = Math.floor(Math.min(aLat, bLat) / GRID_STEP);
      const maxCy = Math.floor(Math.max(aLat, bLat) / GRID_STEP);
      const minCx = Math.floor(Math.min(aLng, bLng) / GRID_STEP);
      const maxCx = Math.floor(Math.max(aLng, bLng) / GRID_STEP);
      for (let cy = minCy; cy <= maxCy; cy++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          const gk = `${cy}:${cx}`;
          let bucket = this.grid.get(gk);
          if (!bucket) {
            bucket = [];
            this.grid.set(gk, bucket);
          }
          bucket.push(segIdx);
        }
      }
    }
  }

  private nodeLat(idx: number): number {
    return this.nodes[idx * 2]!;
  }

  private nodeLng(idx: number): number {
    return this.nodes[idx * 2 + 1]!;
  }

  private snapCandidates(pt: LatLng, mode: TransportMode, limit = 4): SnapHit[] {
    const bit = modeBit(mode);
    const cy0 = Math.floor(pt.lat / GRID_STEP);
    const cx0 = Math.floor(pt.lng / GRID_STEP);
    const seen = new Set<number>();
    const hits: SnapHit[] = [];

    for (let ring = 0; ring <= 2; ring++) {
      for (let dy = -ring; dy <= ring; dy++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.abs(dy) !== ring && Math.abs(dx) !== ring) continue;
          const bucket = this.grid.get(`${cy0 + dy}:${cx0 + dx}`);
          if (!bucket) continue;
          for (const segIdx of bucket) {
            if (seen.has(segIdx)) continue;
            seen.add(segIdx);
            const seg = this.segments[segIdx]!;
            if (((seg.flagsAB | seg.flagsBA) & bit) === 0) continue;
            const p = projectToSegment(
              pt.lat,
              pt.lng,
              this.nodeLat(seg.a),
              this.nodeLng(seg.a),
              this.nodeLat(seg.b),
              this.nodeLng(seg.b),
            );
            if (p.distM <= MAX_SNAP_RADIUS_M) {
              hits.push({ segIdx, t: p.t, proj: { lat: p.lat, lng: p.lng }, snapDistM: p.distM });
            }
          }
        }
      }
      if (hits.length >= limit && ring >= 1) break;
    }

    hits.sort((x, y) => x.snapDistM - y.snapDistM);
    if (hits.length === 0) return [];
    const cutoffM = Math.min(MAX_SNAP_RADIUS_M, hits[0]!.snapDistM + 150);
    return hits.filter(h => h.snapDistM <= cutoffM).slice(0, limit);
  }

  route(start: LatLng, end: LatLng, mode: TransportMode = 'MOTO'): RouteResult {
    if (!Number.isFinite(start.lat) || !Number.isFinite(start.lng) || !Number.isFinite(end.lat) || !Number.isFinite(end.lng)) {
      return { coords: [], distanceM: 0, etaMin: 1, fallbackStraight: true };
    }

    const startHits = this.snapCandidates(start, mode, 4);
    const endHits = this.snapCandidates(end, mode, 4);
    if (startHits.length > 0 && endHits.length > 0) {
      for (const sHit of startHits) {
        for (const eHit of endHits) {
          const res = this.runAStar(start, end, sHit, eHit, mode);
          if (res) return res;
        }
      }
    }

    const straightM = Math.max(1, Math.round(haversineMeters(start, end)));
    return {
      coords: [
        [start.lng, start.lat],
        [end.lng, end.lat],
      ],
      distanceM: straightM,
      etaMin: estimateEtaMinutes(straightM, mode),
      fallbackStraight: true,
    };
  }

  private runAStar(
    rawStart: LatLng,
    rawEnd: LatLng,
    sHit: SnapHit,
    eHit: SnapHit,
    mode: TransportMode,
  ): RouteResult | null {
    const bit = modeBit(mode);
    const sSeg = this.segments[sHit.segIdx]!;
    const eSeg = this.segments[eHit.segIdx]!;

    // Same-segment shortcut (covers short trips along a single road without touching graph search).
    if (sHit.segIdx === eHit.segIdx) {
      const forwardOk = eHit.t >= sHit.t && (sSeg.flagsAB & bit) !== 0;
      const backwardOk = sHit.t >= eHit.t && (sSeg.flagsBA & bit) !== 0;
      if (forwardOk || backwardOk) {
        const roadDistM = Math.abs(eHit.t - sHit.t) * sSeg.distM;
        const totalDistM = Math.max(1, Math.round(sHit.snapDistM + roadDistM + eHit.snapDistM));
        const res: RouteResult = {
          coords: [
            [sHit.proj.lng, sHit.proj.lat],
            [eHit.proj.lng, eHit.proj.lat],
          ],
          distanceM: totalDistM,
          etaMin: estimateEtaMinutes(totalDistM, mode),
          fallbackStraight: false,
        };
        if (sHit.snapDistM > LAST_MILE_THRESHOLD_M) {
          res.lastMileStart = [
            [rawStart.lng, rawStart.lat],
            [sHit.proj.lng, sHit.proj.lat],
          ];
        }
        if (eHit.snapDistM > LAST_MILE_THRESHOLD_M) {
          res.lastMileEnd = [
            [eHit.proj.lng, eHit.proj.lat],
            [rawEnd.lng, rawEnd.lat],
          ];
        }
        return res;
      }
    }

    const n = this.nodeCount;
    const GOAL = n;
    const gScore = new Float64Array(n + 1);
    gScore.fill(Infinity);
    const realDist = new Float64Array(n + 1);
    const parent = new Int32Array(n + 1);
    parent.fill(-1);
    const closed = new Uint8Array(n + 1);
    const heap = new MinHeap();

    const seedStart = (node: number, distM: number, flags: number) => {
      if ((flags & bit) === 0) return;
      const cost = distM * tierWeight(flags, mode);
      if (cost < gScore[node]!) {
        gScore[node] = cost;
        realDist[node] = distM;
        parent[node] = -2; // came from virtual projStart
        const h = haversineMeters({ lat: this.nodeLat(node), lng: this.nodeLng(node) }, eHit.proj);
        heap.push(node, cost + h);
      }
    };

    if ((sSeg.flagsAB & bit) !== 0) seedStart(sSeg.b, (1 - sHit.t) * sSeg.distM, sSeg.flagsAB);
    if ((sSeg.flagsBA & bit) !== 0) seedStart(sSeg.a, sHit.t * sSeg.distM, sSeg.flagsBA);

    const canFinishViaA = (eSeg.flagsAB & bit) !== 0;
    const canFinishViaB = (eSeg.flagsBA & bit) !== 0;
    const goalDistFromA = eHit.t * eSeg.distM;
    const goalCostFromA = goalDistFromA * tierWeight(eSeg.flagsAB, mode);
    const goalDistFromB = (1 - eHit.t) * eSeg.distM;
    const goalCostFromB = goalDistFromB * tierWeight(eSeg.flagsBA, mode);

    const relaxGoal = (node: number) => {
      if (node === eSeg.a && canFinishViaA) {
        const ng = gScore[node]! + goalCostFromA;
        if (ng < gScore[GOAL]!) {
          gScore[GOAL] = ng;
          realDist[GOAL] = realDist[node]! + goalDistFromA;
          parent[GOAL] = node;
          heap.push(GOAL, ng);
        }
      }
      if (node === eSeg.b && canFinishViaB) {
        const ng = gScore[node]! + goalCostFromB;
        if (ng < gScore[GOAL]!) {
          gScore[GOAL] = ng;
          realDist[GOAL] = realDist[node]! + goalDistFromB;
          parent[GOAL] = node;
          heap.push(GOAL, ng);
        }
      }
    };

    let found = false;
    while (heap.size > 0) {
      const top = heap.pop()!;
      const u = top.id;
      if (closed[u]) continue;
      closed[u] = 1;
      if (u === GOAL) {
        found = true;
        break;
      }

      relaxGoal(u);

      const edges = this.adj[u]!;
      const gu = gScore[u]!;
      const ru = realDist[u]!;
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i]!;
        if ((e.flags & bit) === 0 || closed[e.to]) continue;
        const ng = gu + e.distM * tierWeight(e.flags, mode);
        if (ng < gScore[e.to]!) {
          gScore[e.to] = ng;
          realDist[e.to] = ru + e.distM;
          parent[e.to] = u;
          const h = haversineMeters({ lat: this.nodeLat(e.to), lng: this.nodeLng(e.to) }, eHit.proj);
          heap.push(e.to, ng + h);
        }
      }
    }

    if (!found || parent[GOAL] === -1) return null;

    const revNodes: number[] = [];
    let cur = parent[GOAL]!;
    while (cur >= 0) {
      revNodes.push(cur);
      cur = parent[cur]!;
    }
    revNodes.reverse();

    const coords: [number, number][] = [[sHit.proj.lng, sHit.proj.lat]];
    for (const idx of revNodes) {
      const pt: [number, number] = [this.nodeLng(idx), this.nodeLat(idx)];
      const prev = coords[coords.length - 1]!;
      if (Math.abs(prev[0] - pt[0]) > 1e-6 || Math.abs(prev[1] - pt[1]) > 1e-6) {
        coords.push(pt);
      }
    }
    const endCoord: [number, number] = [eHit.proj.lng, eHit.proj.lat];
    const prev = coords[coords.length - 1]!;
    if (Math.abs(prev[0] - endCoord[0]) > 1e-6 || Math.abs(prev[1] - endCoord[1]) > 1e-6) {
      coords.push(endCoord);
    }

    const totalDistM = Math.max(1, Math.round(sHit.snapDistM + realDist[GOAL]! + eHit.snapDistM));
    const res: RouteResult = {
      coords,
      distanceM: totalDistM,
      etaMin: estimateEtaMinutes(totalDistM, mode),
      fallbackStraight: false,
    };
    if (sHit.snapDistM > LAST_MILE_THRESHOLD_M) {
      res.lastMileStart = [
        [rawStart.lng, rawStart.lat],
        [sHit.proj.lng, sHit.proj.lat],
      ];
    }
    if (eHit.snapDistM > LAST_MILE_THRESHOLD_M) {
      res.lastMileEnd = [
        [eHit.proj.lng, eHit.proj.lat],
        [rawEnd.lng, rawEnd.lat],
      ];
    }
    return res;
  }
}
