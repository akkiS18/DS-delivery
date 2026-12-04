/**
 * DS Kuryer K0: pure map helpers (no database). A point is [lat, lng] in degrees. Zones are simple polygons drawn by an administrator;
 * at city scale a flat lat/lng plane is accurate enough for "inside or outside" and for comparing distances.
 */
export type LatLng = readonly [lat: number, lng: number];
export type Polygon = readonly LatLng[];

export const MIN_POINTS = 3;
export const MAX_POINTS = 300;

const validPoint = (p: unknown): p is LatLng =>
  Array.isArray(p) && p.length === 2 && p.every(n => typeof n === 'number' && Number.isFinite(n))
  && (p[0] as number) >= -90 && (p[0] as number) <= 90 && (p[1] as number) >= -180 && (p[1] as number) <= 180;

export const isValidPoint = (lat: unknown, lng: unknown): boolean => validPoint([lat, lng]);

/** Twice the signed area in degree units (shoelace). */
function area2(poly: Polygon): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [y1, x1] = poly[i]!;
    const [y2, x2] = poly[(i + 1) % poly.length]!;
    a += x1 * y2 - x2 * y1;
  }
  return a;
}

const orient = (a: LatLng, b: LatLng, c: LatLng): number => {
  const v = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
  return Math.abs(v) < 1e-15 ? 0 : Math.sign(v);
};
const onSegment = (a: LatLng, b: LatLng, p: LatLng): boolean =>
  Math.min(a[0], b[0]) - 1e-12 <= p[0] && p[0] <= Math.max(a[0], b[0]) + 1e-12
  && Math.min(a[1], b[1]) - 1e-12 <= p[1] && p[1] <= Math.max(a[1], b[1]) + 1e-12;

/** Do segments ab and cd share any point (touching counts)? */
export function segmentsIntersect(a: LatLng, b: LatLng, c: LatLng, d: LatLng): boolean {
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (o1 === 0 && onSegment(a, b, c)) || (o2 === 0 && onSegment(a, b, d))
    || (o3 === 0 && onSegment(c, d, a)) || (o4 === 0 && onSegment(c, d, b));
}

export type PolygonCheck = { ok: true; polygon: LatLng[] } | { ok: false; reason: 'POINTS_COUNT' | 'POINT_INVALID' | 'DUPLICATE_POINT' | 'TOO_SMALL' | 'SELF_INTERSECTING' };

/**
 * Accepts [[lat, lng], ...] from the admin editor. The closing point may be repeated (it is dropped). Refuses: wrong count, a bad
 * coordinate, two equal neighbours, a near-zero area (a line), and crossing edges (a figure eight), because "inside" is meaningless then.
 */
export function checkPolygon(input: unknown): PolygonCheck {
  if (!Array.isArray(input)) return { ok: false, reason: 'POINTS_COUNT' };
  if (!input.every(validPoint)) return { ok: false, reason: 'POINT_INVALID' };
  const pts = (input as LatLng[]).map(p => [p[0], p[1]] as LatLng);
  if (pts.length > 1 && pts[0]![0] === pts[pts.length - 1]![0] && pts[0]![1] === pts[pts.length - 1]![1]) pts.pop();
  if (pts.length < MIN_POINTS || pts.length > MAX_POINTS) return { ok: false, reason: 'POINTS_COUNT' };
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
    if (a[0] === b[0] && a[1] === b[1]) return { ok: false, reason: 'DUPLICATE_POINT' };
  }
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue; // neighbouring edges share a vertex by design
      if (segmentsIntersect(pts[i]!, pts[(i + 1) % n]!, pts[j]!, pts[(j + 1) % n]!)) return { ok: false, reason: 'SELF_INTERSECTING' };
    }
  }
  // Checked after the crossing test (a figure eight has zero net area). 1e-8 square degrees is roughly 100 m2 here: smaller is a slip of the finger.
  if (Math.abs(area2(pts)) / 2 < 1e-8) return { ok: false, reason: 'TOO_SMALL' };
  return { ok: true, polygon: pts };
}

/** Ray casting with the half-open rule: on a border shared by two zones a point lands in exactly one of them. */
export function pointInPolygon(p: LatLng, poly: Polygon): boolean {
  const [y, x] = p;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i]!;
    const [yj, xj] = poly[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export interface ZoneShape { id: string; polygon: Polygon }
export type ZoneHit = { result: 'ZONE'; zoneId: string } | { result: 'NONE' } | { result: 'AMBIGUOUS'; zoneIds: string[] };

/** The zone a point is in. Inside two overlapping zones = AMBIGUOUS: no price is guessed (the editor shows the overlap to the admin). */
export function zoneOf(p: LatLng, zones: readonly ZoneShape[]): ZoneHit {
  const hits = zones.filter(z => pointInPolygon(p, z.polygon)).map(z => z.id);
  if (hits.length === 0) return { result: 'NONE' };
  if (hits.length === 1) return { result: 'ZONE', zoneId: hits[0]! };
  return { result: 'AMBIGUOUS', zoneIds: hits.sort() };
}

/** Pairs of zones whose areas overlap (an edge crossing, or one inside the other). A shared border alone is fine. */
export function overlappingZones(zones: readonly ZoneShape[]): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (let i = 0; i < zones.length; i++) {
    for (let j = i + 1; j < zones.length; j++) {
      const a = zones[i]!, b = zones[j]!;
      if (polygonsOverlap(a.polygon, b.polygon)) out.push([a.id, b.id].sort() as [string, string]);
    }
  }
  return out;
}

const centroidOfEdge = (a: LatLng, b: LatLng): LatLng => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/**
 * True when the interiors overlap. Two edges crossing properly (not merely touching or running along each other) mean overlap. Otherwise
 * one may lie inside the other: a vertex or edge midpoint of one strictly inside the other (not on its border) decides that.
 */
export function polygonsOverlap(a: Polygon, b: Polygon): boolean {
  for (let i = 0; i < a.length; i++) {
    const a1 = a[i]!, a2 = a[(i + 1) % a.length]!;
    for (let j = 0; j < b.length; j++) {
      const b1 = b[j]!, b2 = b[(j + 1) % b.length]!;
      const o1 = orient(a1, a2, b1), o2 = orient(a1, a2, b2), o3 = orient(b1, b2, a1), o4 = orient(b1, b2, a2);
      if (o1 * o2 < 0 && o3 * o4 < 0) return true; // a proper crossing
    }
  }
  const strictlyInside = (p: LatLng, poly: Polygon): boolean => {
    if (!pointInPolygon(p, poly)) return false;
    for (let i = 0; i < poly.length; i++) if (orient(poly[i]!, poly[(i + 1) % poly.length]!, p) === 0 && onSegment(poly[i]!, poly[(i + 1) % poly.length]!, p)) return false;
    return true;
  };
  // Vertices and edge midpoints of one strictly inside the other: catches containment and overlaps whose edges only touch at vertices.
  const probes = (p: Polygon): LatLng[] => p.flatMap((v, i) => [v, centroidOfEdge(v, p[(i + 1) % p.length]!)]);
  return probes(a).some(p => strictlyInside(p, b)) || probes(b).some(p => strictlyInside(p, a));
}

/** Great-circle distance in metres (haversine). Used for "the nearest courier" and the 300 m delivery check later. */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const rad = (d: number): number => (d * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
