import * as maplibregl from 'maplibre-gl';
import type { Feature, FeatureCollection } from 'geojson';
import { MAP_BOUNDS, TOWN_CENTER } from '../../lib/mapConfig';
import { labelPoint, roundLatLng, snapTo, type EditorZone } from '../../zone-editor/editor';
import type { LatLng } from '../../zone-editor/geo';
import { mapFile, style, svg } from './map';

/** The map for drawing zones and putting places: it shows what it is given and tells what was clicked, dragged or added. It decides nothing (zone-editor/editor.ts does). */
export interface EditScene {
  zones: EditorZone[];
  /** The zone under the hand: its corners can be dragged, the small dots between them become new corners. */
  shape: readonly LatLng[] | null; corner: number | null; overlap: string | null;
  spots: Array<{ id: string; name: string; at: LatLng; kind: 'shop' | 'place'; off: boolean; on: boolean }>;
  /** The one point being put down. */
  pin: LatLng | null;
  /** From where to where the price was asked. */
  way: readonly [LatLng, LatLng] | null;
  cross: boolean;
}
export interface EditEvents { tap(p: LatLng): void; corner(i: number): void; move(i: number, p: LatLng): void; add(after: number, p: LatLng): void; pin(p: LatLng): void; spot(id: string): void; zone(id: string): void }

const NOTHING: FeatureCollection = { type: 'FeatureCollection', features: [] };
const ring = (pts: readonly LatLng[]): Array<[number, number]> => [...pts, pts[0]!].map(p => [p[1], p[0]]);
const area = (pts: readonly LatLng[], properties: Record<string, unknown> = {}): Feature => ({ type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [ring(pts)] } });
const PAD = { top: 60, bottom: 60, left: 350, right: 380 };

export class EditMap {
  private map: maplibregl.Map | null = null;
  private scene: EditScene | null = null;
  private handles: maplibregl.Marker[] = [];
  private labels: maplibregl.Marker[] = [];
  private spots: maplibregl.Marker[] = [];
  private pinMark: maplibregl.Marker | null = null;
  private dragged = 0;
  private dead = false;
  private drawn = '';

  constructor(private readonly on: EditEvents) {}

  async start(box: HTMLElement): Promise<void> {
    const url = await mapFile();
    if (this.dead) return;
    const map = new maplibregl.Map({
      container: box, style: style(url), center: [TOWN_CENTER.lng, TOWN_CENTER.lat], zoom: 13.6, minZoom: 9, maxZoom: 18.5,
      maxBounds: [[MAP_BOUNDS[0], MAP_BOUNDS[1]], [MAP_BOUNDS[2], MAP_BOUNDS[3]]], attributionControl: false, dragRotate: false, pitchWithRotate: false, fadeDuration: 100,
    });
    this.map = map;
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.touchZoomRotate.disableRotation();
    map.keyboard.disable();
    map.on('error', e => console.warn('[map]', e.error?.message));
    map.on('click', e => {
      if (Date.now() - this.dragged < 350) return; // the click that ends a drag
      if (this.scene && !this.scene.cross) { const z = map.queryRenderedFeatures(e.point, { layers: ['z-fill'] })[0]; if (z) { this.on.zone(String(z.properties.id)); return; } }
      this.on.tap(this.place(e.lngLat));
    });
    await new Promise<void>(done => { map.once('load', () => done()); });
    if (this.dead) return;
    for (const id of ['zones', 'shape', 'overlap', 'way']) map.addSource(id, { type: 'geojson', data: NOTHING });
    map.addLayer({ id: 'z-fill', type: 'fill', source: 'zones', paint: { 'fill-color': ['case', ['get', 'active'], '#014BAA', '#5B6675'], 'fill-opacity': 0.1 } });
    map.addLayer({ id: 'z-line', type: 'line', source: 'zones', paint: { 'line-color': ['case', ['get', 'active'], '#014BAA', '#5B6675'], 'line-width': 2, 'line-dasharray': [3, 2] } });
    map.addLayer({ id: 'o-fill', type: 'fill', source: 'overlap', paint: { 'fill-color': '#C62828', 'fill-opacity': 0.22 } });
    map.addLayer({ id: 's-fill', type: 'fill', source: 'shape', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#014BAA', 'fill-opacity': 0.16 } });
    map.addLayer({ id: 's-line', type: 'line', source: 'shape', paint: { 'line-color': '#014BAA', 'line-width': 3 } });
    map.addLayer({ id: 'w-line', type: 'line', source: 'way', paint: { 'line-color': '#0C1B33', 'line-width': 2.5, 'line-dasharray': [1, 2] } });
    if (this.scene) this.draw(this.scene);
  }

  stop(): void { this.dead = true; this.map?.remove(); this.map = null; }
  satellite(on: boolean): void { this.map?.setLayoutProperty('sat', 'visibility', on ? 'visible' : 'none'); }

  private source(id: string): maplibregl.GeoJSONSource | undefined { return this.map?.getSource(id) as maplibregl.GeoJSONSource | undefined; }

  /** Where a click or a dragged corner lands: close to a neighbour's corner it takes that corner's own numbers, so the two zones share one line. */
  private place(at: maplibregl.LngLat): LatLng {
    const s = this.scene, near = s?.shape ? s.zones.flatMap(z => z.polygon.map(p => ({ at: this.map!.project([p[1], p[0]]), point: p }))) : [];
    return snapTo(this.map!.project(at), near) ?? roundLatLng([at.lat, at.lng]);
  }

  draw(s: EditScene): void {
    this.scene = s;
    if (!this.map || !this.source('zones')) return;
    this.map.getCanvas().style.cursor = s.cross ? 'crosshair' : '';
    this.source('zones')!.setData({ type: 'FeatureCollection', features: s.zones.filter(z => z.polygon.length > 2).map(z => area(z.polygon, { id: z.id, active: z.isActive })) });
    const over = s.zones.find(z => z.id === s.overlap);
    this.source('overlap')!.setData(over ? { type: 'FeatureCollection', features: [area(over.polygon)] } : NOTHING);
    this.source('way')!.setData(s.way ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: s.way.map(p => [p[1], p[0]]) } }] } : NOTHING);
    this.line(s.shape ?? []);
    this.drawHandles(s);
    this.drawPin(s.pin);
    const key = JSON.stringify([s.spots, s.zones.map(z => [z.id, z.name, z.isActive, z.polygon])]);
    if (key === this.drawn) return; // the slow poll brings the same places again: nothing may blink under the hand
    this.drawn = key;
    this.labels.forEach(m => m.remove()); this.spots.forEach(m => m.remove());
    this.labels = s.zones.flatMap(z => {
      const at = labelPoint(z.polygon);
      if (!at) return [];
      const el = document.createElement('div');
      el.className = 'e-zone'; el.dataset.off = String(!z.isActive); el.textContent = z.isActive ? z.name : `${z.name}, öçiq`;
      return [new maplibregl.Marker({ element: el }).setLngLat([at[1], at[0]]).addTo(this.map!)];
    });
    this.spots = s.spots.map(x => {
      const el = document.createElement('button'), name = document.createElement('span');
      el.type = 'button'; el.className = 'e-spot'; el.dataset.kind = x.kind; el.dataset.off = String(x.off); el.dataset.on = String(x.on);
      el.innerHTML = `<i>${svg(x.kind === 'shop' ? 'shop' : 'pin', 14)}</i>`; name.textContent = x.name; el.append(name);
      el.addEventListener('click', e => { if (this.scene?.cross) return; e.stopPropagation(); this.on.spot(x.id); });
      return new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, -12] }).setLngLat([x.at[1], x.at[0]]).addTo(this.map!);
    });
  }

  private line(pts: readonly LatLng[]): void {
    this.source('shape')?.setData(pts.length > 2 ? { type: 'FeatureCollection', features: [area(pts)] } : pts.length === 2 ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts.map(p => [p[1], p[0]]) } }] } : NOTHING);
  }

  private drawHandles(s: EditScene): void {
    this.handles.forEach(m => m.remove());
    this.handles = [];
    const pts = s.shape;
    if (!pts) return;
    const handle = (cls: string, label: string, at: LatLng, live: (p: LatLng) => LatLng[], done: (p: LatLng) => void, press: () => void): void => {
      const el = document.createElement('button');
      el.type = 'button'; el.className = cls; el.setAttribute('aria-label', label); el.title = label;
      el.addEventListener('click', e => { e.stopPropagation(); if (Date.now() - this.dragged > 350) press(); });
      const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([at[1], at[0]]).addTo(this.map!);
      m.on('drag', () => { const p = m.getLngLat(); this.line(live([p.lat, p.lng])); });
      m.on('dragend', () => { this.dragged = Date.now(); done(this.place(m.getLngLat())); });
      this.handles.push(m);
    };
    pts.forEach((p, i) => handle(`e-corner${i === s.corner ? ' on' : ''}`, `${i + 1}-burçak`, p, x => pts.map((y, n) => (n === i ? x : y)), x => this.on.move(i, x), () => this.on.corner(i)));
    if (pts.length > 2) pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]!, mid: LatLng = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; handle('e-mid', 'Suring: yangi burçak', mid, x => [...pts.slice(0, i + 1), x, ...pts.slice(i + 1)], x => this.on.add(i, x), () => this.on.add(i, roundLatLng(mid))); });
  }

  private drawPin(at: LatLng | null): void {
    if (!at) { this.pinMark?.remove(); this.pinMark = null; return; }
    if (!this.pinMark) {
      const el = document.createElement('div');
      el.className = 'm-pick'; el.innerHTML = svg('pin', 40);
      this.pinMark = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, 5], draggable: true }).setLngLat([at[1], at[0]]).addTo(this.map!);
      this.pinMark.on('dragend', () => { this.dragged = Date.now(); const p = this.pinMark!.getLngLat(); this.on.pin(roundLatLng([p.lat, p.lng])); });
    } else this.pinMark.setLngLat([at[1], at[0]]);
  }

  /** Shows all of [pts] between the two panels; one point is only brought into sight. */
  fit(pts: readonly LatLng[]): void {
    const m = this.map;
    if (!m || !pts.length) return;
    if (pts.length === 1) { m.easeTo({ center: [pts[0]![1], pts[0]![0]], zoom: Math.max(m.getZoom(), 16), padding: PAD, duration: 350 }); return; }
    const lat = pts.map(p => p[0]), lng = pts.map(p => p[1]);
    m.fitBounds([[Math.min(...lng), Math.min(...lat)], [Math.max(...lng), Math.max(...lat)]], { padding: PAD, duration: 350, maxZoom: 17 });
  }
}
