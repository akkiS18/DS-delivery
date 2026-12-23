/**
 * DS Kuryer K1: the zone editor's pure logic (no map library, no DOM), so it is testable in node. The page (main.ts) draws; this file decides.
 * Texts are in the new Uzbek Latin alphabet, like the DS Admin app that opens this page.
 */
import { checkPolygon, polygonsOverlap, zoneOf, type LatLng } from './geo';

export interface EditorZone { id: string; name: string; isActive: boolean; polygon: LatLng[] }
export interface EditorRestaurant { id: string; name: string; lat: number | null; lng: number | null }
export type EditorMode = 'zone' | 'point';
export interface EditorInput {
  mode: EditorMode;
  /** point mode: whose place it is, for the words on the page. */
  pointFor: 'restaurant' | 'customer';
  zones: EditorZone[];
  restaurants: EditorRestaurant[];
  /** zone mode: the zone being reshaped, or null for a new one. */
  editZoneId: string | null;
  /** point mode: the restaurant whose pickup point is being placed. */
  pointRestaurantId: string | null;
}

/** Six decimals (about 10 cm), what the server keeps. Snapped points keep the neighbour's numbers exactly. */
export const round6 = (n: number): number => Number(n.toFixed(6));
export const roundLatLng = (p: LatLng): LatLng => [round6(p[0]), round6(p[1])];

/** How close (screen pixels) a tap must be to a neighbour's corner to take its exact coordinates. */
export const SNAP_PX = 18;

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
const pointOf = (v: unknown): LatLng | null => (Array.isArray(v) && v.length === 2 && finite(v[0]) && finite(v[1]) ? [v[0], v[1]] : null);

/** The data the app hands over, checked field by field: a malformed entry is dropped, never half drawn. */
export function parseInput(raw: unknown): EditorInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const mode = o.mode === 'point' ? 'point' : o.mode === 'zone' ? 'zone' : null;
  if (!mode) return null;
  const zones: EditorZone[] = [];
  for (const z of Array.isArray(o.zones) ? o.zones : []) {
    const r = (z ?? {}) as Record<string, unknown>;
    const id = str(r.id, 40), name = str(r.name, 80);
    const poly = Array.isArray(r.polygon) ? r.polygon.map(pointOf) : [];
    if (!id || !name || poly.some(p => p === null)) continue;
    zones.push({ id, name, isActive: r.isActive !== false, polygon: poly as LatLng[] });
  }
  const restaurants: EditorRestaurant[] = [];
  for (const x of Array.isArray(o.restaurants) ? o.restaurants : []) {
    const r = (x ?? {}) as Record<string, unknown>;
    const id = str(r.id, 40), name = str(r.name, 200);
    if (!id || !name) continue;
    const has = finite(r.lat) && finite(r.lng);
    restaurants.push({ id, name, lat: has ? (r.lat as number) : null, lng: has ? (r.lng as number) : null });
  }
  return {
    mode, zones, restaurants,
    pointFor: o.pointFor === 'customer' ? 'customer' : 'restaurant',
    editZoneId: typeof o.editZoneId === 'string' && zones.some(z => z.id === o.editZoneId) ? o.editZoneId : null,
    pointRestaurantId: typeof o.pointRestaurantId === 'string' && restaurants.some(r => r.id === o.pointRestaurantId) ? o.pointRestaurantId : null,
  };
}

export interface ScreenPoint { x: number; y: number }

/** The nearest candidate corner within [radius] pixels, or null (then the tap's own rounded position is used). */
export function snapTo(tap: ScreenPoint, candidates: ReadonlyArray<{ at: ScreenPoint; point: LatLng }>, radius = SNAP_PX): LatLng | null {
  let best: LatLng | null = null;
  let bestD = radius * radius;
  for (const c of candidates) {
    const d = (c.at.x - tap.x) ** 2 + (c.at.y - tap.y) ** 2;
    if (d <= bestD) { bestD = d; best = c.point; }
  }
  return best;
}

export type Tone = 'ok' | 'warn' | 'bad';
export interface ShapeStatus { canSave: boolean; tone: Tone; text: string; overlapZoneId?: string }

const SHAPE_TEXT: Record<string, string> = {
  POINTS_COUNT: 'Nuqtalar 3 tadan 300 tagaça bölsin.',
  POINT_INVALID: 'Nuqta notöğri. Uni öçirib, qayta qöying.',
  DUPLICATE_POINT: 'Ikki nuqta bir joyda. Birini öçiring.',
  SELF_INTERSECTING: 'Çiziqlar kesişib qoldi. Nuqtalarni çegara böylab, ketma-ket qöying.',
  TOO_SMALL: 'Zona juda kiçik.',
};

/** What the bottom line says about the zone being drawn, and whether "Saqlaş" is allowed. The server checks the same rules again. */
export function shapeStatus(points: readonly LatLng[], others: readonly EditorZone[]): ShapeStatus {
  if (points.length < 3) return { canSave: false, tone: 'warn', text: `${points.length} nuqta. Kamida 3 ta nuqta qöying.` };
  const shape = checkPolygon(points);
  if (!shape.ok) return { canSave: false, tone: 'bad', text: SHAPE_TEXT[shape.reason] ?? 'Zona şakli notöğri.' };
  const hit = others.find(o => o.isActive && polygonsOverlap(shape.polygon, o.polygon));
  if (hit) {
    return {
      canSave: false, tone: 'bad', overlapZoneId: hit.id,
      text: `«${hit.name}» zonasi bilan ustma-ust tuşdi. Umumiy çegarada uning burçaklariga yaqin bosing: nuqta yopişadi.`,
    };
  }
  return { canSave: true, tone: 'ok', text: `${points.length} nuqta. Saqlaş mumkin.` };
}

/** Point mode: which active zone the restaurant's point falls in (a point outside every zone can still be saved, with a warning). */
export function pointStatus(p: LatLng, zones: readonly EditorZone[]): ShapeStatus {
  const active = zones.filter(z => z.isActive);
  const hit = zoneOf(p, active);
  if (hit.result === 'ZONE') return { canSave: true, tone: 'ok', text: `«${active.find(z => z.id === hit.zoneId)?.name ?? ''}» zonasida.` };
  if (hit.result === 'AMBIGUOUS') return { canSave: true, tone: 'warn', text: 'Ikki zona ustma-ust: bu nuqtaga kuryer narxi çiqmaydi.' };
  return { canSave: true, tone: 'warn', text: 'Heç qaysi zonada emas: bu restoranga kuryer narxi çiqmaydi.' };
}

/** Undo history of the drawn corners. Every change is one step; "Orqaga" goes back one. */
export class History {
  private past: LatLng[][] = [];
  constructor(public points: LatLng[] = []) {}
  get canUndo(): boolean { return this.past.length > 0; }
  set(next: LatLng[]): void { this.past.push(this.points); if (this.past.length > 200) this.past.shift(); this.points = next; }
  undo(): void { const prev = this.past.pop(); if (prev) this.points = prev; }
}

/** Inserts a corner after [after] (or at the end when nothing is selected) and returns the new list and the new corner's index. */
export function insertAfter(points: readonly LatLng[], after: number | null, p: LatLng): { points: LatLng[]; index: number } {
  const at = after === null || after < 0 || after >= points.length ? points.length : after + 1;
  const next = [...points.slice(0, at), p, ...points.slice(at)];
  return { points: next, index: at };
}

/** A rough middle for the zone's name label (the average corner is good enough for city blocks). */
export function labelPoint(poly: readonly LatLng[]): LatLng | null {
  if (poly.length === 0) return null;
  const s = poly.reduce((a, p) => [a[0] + p[0], a[1] + p[1]] as LatLng, [0, 0] as LatLng);
  return [s[0] / poly.length, s[1] / poly.length];
}
