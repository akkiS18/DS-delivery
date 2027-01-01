import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { layers, namedFlavor } from '@protomaps/basemaps';
import { PMTiles, Protocol } from 'pmtiles';
import type { FeatureCollection, Feature } from 'geojson';
import { MAP_BOUNDS, MAP_FILE, TOWN_CENTER, type LatLng } from '../../lib/mapConfig';
import { Glider } from '../../lib/glide';
import { LiveSpots } from '../../lib/liveSpots';
import { BufferSource, loadWholeFile } from '../../lib/mapSource';
import { RoadIndex, type RoadGraph } from '../../courier-route/router';
import { iconPath } from './icons';

/** The live map under everything: restaurants, customers, DS couriers and the ways between them. It only draws what MapStage gives it. */
export interface MapScene {
  shops: Array<{ id: string; name: string; lat: number; lng: number; count: number }>;
  orders: Array<{ code: string; lat: number; lng: number; from: LatLng | null; urgent: boolean; selected: boolean }>;
  couriers: Array<{ id: string; name: string; lat: number; lng: number; busy: boolean; stale: boolean }>;
}
export interface MapEvents { order(code: string): void; shop(id: string): void; ground(): void; picked(p: LatLng): void }

const FONT = ['Segoe UI Semibold'];
const NAME: maplibregl.ExpressionSpecification = ['coalesce', ['get', 'name:uz'], ['get', 'name']];
const BLUE = '#014BAA', RED = '#C62828', INK = '#3F5878';
/** Room the two floating panels take, so nothing important is fitted under them. */
const PAD = { top: 70, bottom: 80, left: 380, right: 80 };
const PANEL = 390;

/** The map file and the roads are read once, however many maps are on the screens. */
let file: Promise<string> | null = null;
export const mapFile = (): Promise<string> => (file ??= (async () => {
  maplibregl.setWorkerUrl(new URL(workerUrl, document.baseURI).href);
  const protocol = new Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  const url = new URL(MAP_FILE, document.baseURI).href;
  protocol.add(new PMTiles(new BufferSource(url, await loadWholeFile(url))));
  return url;
})().catch(e => { file = null; throw e; }));
export interface Place { id: string; name: string; kind: string; lat: number; lng: number; tier: string }
const read = async <T>(f: string): Promise<T | null> => { try { const r = await fetch(new URL(`map/${f}`, document.baseURI)); return r.ok ? await r.json() as T : null; } catch { return null; } };
let roads: Promise<RoadIndex | null> | null = null;
const loadRoads = (): Promise<RoadIndex | null> => (roads ??= read<RoadGraph>('paxtachi-roads.json').then(g => (g ? new RoadIndex(g) : null)));
let places: Promise<Place[]> | null = null;
export const loadPlaces = (): Promise<Place[]> => (places ??= read<{ places: Place[] }>('paxtachi-places.json').then(p => p?.places ?? []));
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

export function style(key: string): maplibregl.StyleSpecification {
  const flavor = { ...namedFlavor('light'), earth: '#F4EFEA', buildings: '#E6DED6', minor_a: '#FFFFFF', minor_b: '#FFFFFF', major: '#FFF3DA', minor_casing: '#DDD4CA',
    major_casing_early: '#E4CFA0', major_casing_late: '#E4CFA0', minor_service: '#FFFFFF', minor_service_casing: '#D8D2C7', railway: '#9A93A5' };
  const base = layers('p', flavor).filter(l => l.type !== 'symbol') as unknown as maplibregl.LayerSpecification[];
  const halo = (color: string, width = 1.6): maplibregl.SymbolLayerSpecification['paint'] => ({ 'text-color': color, 'text-halo-color': '#FFFFFF', 'text-halo-width': width });
  // Street names are drawn with a font of Windows itself: nothing is downloaded (MapLibre does that when a style names no glyphs).
  const street = (id: string, kinds: string[], minzoom: number, size: number, color: string): maplibregl.LayerSpecification => ({
    id, type: 'symbol', source: 'p', 'source-layer': 'roads', minzoom, filter: ['in', ['get', 'kind'], ['literal', kinds]],
    layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': FONT, 'text-size': size, 'symbol-spacing': 230, 'text-max-angle': 35, 'text-padding': 4 }, paint: halo(color),
  });
  return {
    version: 8,
    sources: {
      p: { type: 'vector', url: `pmtiles://${key}`, attribution: '© OpenStreetMap' },
      esri: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 17, attribution: '© Esri, Maxar' },
      ways: { type: 'geojson', data: EMPTY }, places: { type: 'geojson', data: EMPTY },
    },
    layers: [
      ...base,
      { id: 'sat', type: 'raster', source: 'esri', layout: { visibility: 'none' } },
      { id: 'way-soft', type: 'line', source: 'ways', filter: ['!', ['get', 'main']], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.6, 'line-dasharray': [0.4, 2.2] } },
      { id: 'way-edge', type: 'line', source: 'ways', filter: ['get', 'main'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': 10 } },
      { id: 'way-main', type: 'line', source: 'ways', filter: ['get', 'main'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 5.5 } },
      street('r-minor', ['minor_road', 'other', 'path'], 14, 11, '#5C6470'),
      street('r-major', ['major_road', 'highway'], 13, 12.5, '#3D4653'),
      street('r-rail', ['rail'], 13.5, 11, '#7A6F86'),
      { id: 'landmarks', type: 'symbol', source: 'places', minzoom: 15.3, layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11.5, 'text-max-width': 9, 'text-padding': 6 }, paint: halo('#6A5A48', 1.8) },
      { id: 'towns', type: 'symbol', source: 'p', 'source-layer': 'places', layout: { 'text-field': NAME, 'text-font': FONT, 'text-size': ['interpolate', ['linear'], ['zoom'], 10, 12, 16, 17], 'text-max-width': 8 }, paint: halo('#2B2F38', 2) },
    ],
  };
}

export const svg = (n: Parameters<typeof iconPath>[0], s = 18): string =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${iconPath(n)}"/></svg>`;

export class LiveMap {
  private map: maplibregl.Map | null = null;
  private roads: RoadIndex | null = null;
  private ways = new Map<string, Array<[number, number]>>();
  private shops = new Map<string, maplibregl.Marker>();
  private orders = new Map<string, maplibregl.Marker>();
  private readonly spots = new LiveSpots();
  private couriers = new Map<string, { marker: maplibregl.Marker; glider: Glider }>();
  private scene: MapScene = { shops: [], orders: [], couriers: [] };
  private pickPin: maplibregl.Marker | null = null;
  private frame: number | null = null;
  private fitted = false;
  private dead = false;

  /** [pad]: a small map without panels over it needs little room at its edges. */
  constructor(private readonly on: MapEvents, private readonly pad: typeof PAD = PAD) {}

  async start(box: HTMLElement): Promise<void> {
    const url = await mapFile();
    if (this.dead) return;
    const map = new maplibregl.Map({
      container: box, style: style(url), center: [TOWN_CENTER.lng, TOWN_CENTER.lat], zoom: 14.4, minZoom: 10, maxZoom: 18.5,
      maxBounds: [[MAP_BOUNDS[0], MAP_BOUNDS[1]], [MAP_BOUNDS[2], MAP_BOUNDS[3]]], attributionControl: false, dragRotate: false, pitchWithRotate: false, fadeDuration: 100,
    });
    this.map = map;
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.touchZoomRotate.disableRotation();
    map.keyboard.disable(); // the arrow keys walk the order list
    map.on('error', e => console.warn('[map]', e.error?.message));
    map.on('click', e => { if (this.pickPin) { this.pickPin.setLngLat(e.lngLat); this.on.picked({ lat: e.lngLat.lat, lng: e.lngLat.lng }); } else this.on.ground(); });
    const names = (): void => { box.dataset.near = String(map.getZoom() >= 15.3); };
    map.on('zoom', names); names();
    await new Promise<void>(done => { map.once('load', () => done()); });
    if (this.dead) return;
    this.draw(this.scene);
    void this.loadExtras();
  }

  /** Roads and place names come after the first picture: the map is usable without them. */
  private async loadExtras(): Promise<void> {
    const [index, list] = await Promise.all([loadRoads(), loadPlaces()]);
    if (this.dead || !this.map) return;
    if (index) { this.roads = index; this.ways.clear(); this.drawWays(); }
    if (list.length) {
      const features = list.filter(p => p.tier === 'ds' || p.tier === 'poi').map((p): Feature => ({ type: 'Feature', properties: { name: p.name }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } }));
      (this.map.getSource('places') as maplibregl.GeoJSONSource).setData({ type: 'FeatureCollection', features });
    }
  }

  private way(from: LatLng, to: LatLng): Array<[number, number]> {
    const key = [from.lat, from.lng, to.lat, to.lng].map(n => n.toFixed(5)).join();
    let hit = this.ways.get(key);
    if (!hit) {
      if (!this.roads) return [];
      const r = this.roads.route(from, to, 'CAR');
      // No road near one of the points: no line at all, a straight one would be a lie.
      hit = r.fallbackStraight ? [] : [...(r.lastMileStart ? [r.lastMileStart[0]] : []), ...r.coords, ...(r.lastMileEnd ? [r.lastMileEnd[1]] : [])];
      if (this.ways.size > 300) this.ways.clear();
      this.ways.set(key, hit);
    }
    return hit;
  }

  private drawWays(): void {
    const features = this.scene.orders.flatMap((o): Feature[] => {
      const line = o.from ? this.way(o.from, o) : [];
      return line.length > 1 ? [{ type: 'Feature', properties: { main: o.selected, color: o.urgent ? RED : o.selected ? BLUE : '#5B7FB5' }, geometry: { type: 'LineString', coordinates: line } }] : [];
    });
    (this.map?.getSource('ways') as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
  }

  private button(cls: string, click: () => void): HTMLButtonElement {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = cls;
    el.tabIndex = -1; // the same things are reachable from the list with the keyboard
    el.addEventListener('click', e => { e.stopPropagation(); if (!this.pickPin) click(); });
    return el;
  }
  private static drop<T>(have: Map<string, T>, keep: Set<string>, remove: (t: T) => void): void { for (const [k, v] of have) if (!keep.has(k)) { remove(v); have.delete(k); } }

  draw(scene: MapScene): void {
    this.scene = scene;
    const map = this.map;
    if (!map?.isStyleLoaded() && !map?.getSource('ways')) return;

    LiveMap.drop(this.shops, new Set(scene.shops.map(s => s.id)), m => m.remove());
    for (const s of scene.shops) {
      let m = this.shops.get(s.id);
      if (!m) {
        const el = this.button('m-shop', () => this.on.shop(s.id));
        el.innerHTML = `<i>${svg('shop')}<u></u></i><span></span>`;
        m = new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, -17] }).setLngLat([s.lng, s.lat]).addTo(map);
        this.shops.set(s.id, m);
      }
      m.setLngLat([s.lng, s.lat]);
      const el = m.getElement();
      el.dataset.busy = String(s.count > 0);
      el.querySelector('span')!.textContent = s.name;
      el.querySelector('u')!.textContent = s.count > 0 ? String(s.count) : '';
      el.setAttribute('aria-label', s.name);
    }

    LiveMap.drop(this.orders, new Set(scene.orders.map(o => o.code)), m => m.remove());
    for (const o of scene.orders) {
      let m = this.orders.get(o.code);
      if (!m) {
        const el = this.button('m-order', () => this.on.order(o.code));
        el.innerHTML = '<b></b><i></i>';
        el.querySelector('b')!.textContent = o.code;
        m = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([o.lng, o.lat]).addTo(map);
        this.orders.set(o.code, m);
      }
      m.setLngLat([o.lng, o.lat]);
      const el = m.getElement();
      el.style.setProperty('--c', o.urgent ? RED : o.selected ? BLUE : INK);
      el.dataset.selected = String(o.selected);
    }

    const now = performance.now();
    LiveMap.drop(this.couriers, new Set(scene.couriers.map(c => c.id)), c => c.marker.remove());
    for (const c of scene.couriers) {
      let hit = this.couriers.get(c.id);
      if (!hit) {
        const el = document.createElement('div');
        el.className = 'm-courier';
        el.innerHTML = `<i>${svg('bag')}</i><span></span>`;
        hit = { marker: new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, -18], subpixelPositioning: true }).setLngLat([c.lng, c.lat]).addTo(map), glider: new Glider(c, now, 800, 11_000) };
        this.couriers.set(c.id, hit);
      }
      hit.glider.push(this.spots.pick(c.id, { lat: c.lat, lng: c.lng }, now), null, now);
      const el = hit.marker.getElement();
      el.dataset.busy = String(c.busy);
      el.dataset.stale = String(c.stale);
      el.querySelector('span')!.textContent = c.name;
    }
    if (this.frame === null) this.frame = requestAnimationFrame(this.glide);
    this.drawWays();
    if (!this.fitted && (scene.orders.length || scene.shops.length)) { this.fitted = true; this.fitAll(false); }
  }

  /** A point from the live line, between two lists. */
  move(id: string, lat: number, lng: number): void {
    const now = performance.now();
    const hit = this.couriers.get(id);
    if (!this.spots.hear(id, lat, lng, now) || !hit) return;
    hit.glider.push({ lat, lng }, null, now);
    hit.marker.getElement().dataset.stale = 'false';
    if (this.frame === null && !this.dead) this.frame = requestAnimationFrame(this.glide);
  }

  private glide = (): void => {
    this.frame = null;
    const now = performance.now();
    let moving = false;
    for (const { marker, glider } of this.couriers.values()) {
      const p = glider.position(now);
      marker.setLngLat([p.lng, p.lat]);
      if (!glider.done(now)) moving = true;
    }
    if (moving && !this.dead) this.frame = requestAnimationFrame(this.glide);
  };

  private fit(points: LatLng[], animate: boolean, maxZoom: number, panel = false): void {
    if (!this.map || !points.length) return;
    const b = new maplibregl.LngLatBounds();
    points.forEach(p => b.extend([p.lng, p.lat]));
    this.map.fitBounds(b, { padding: { ...this.pad, right: this.pad.right + (panel && this.pad === PAD ? PANEL : 0) }, maxZoom, animate, duration: 500 });
  }
  /** Everything that is going on now; with nothing going on, the restaurants. */
  fitAll(animate = true): void {
    const busy = [...this.scene.orders, ...this.scene.shops.filter(s => s.count > 0), ...this.scene.couriers];
    this.fit(busy.length ? busy : this.scene.shops, animate, 16);
  }
  showOrder(code: string): void { const o = this.scene.orders.find(x => x.code === code); if (o) this.fit([o, ...(o.from ? [o.from] : [])], true, 16.5, true); }
  showPoint(p: LatLng): void { this.map?.easeTo({ center: [p.lng, p.lat], zoom: Math.max(this.map.getZoom(), 16), duration: 500 }); }
  satellite(on: boolean): void { this.map?.setLayoutProperty('sat', 'visibility', on ? 'visible' : 'none'); }

  /** "Manzil özgardi": one pin that follows the clicks (or is dragged) while everything else stops answering. */
  pick(at: LatLng | null): void {
    this.pickPin?.remove();
    this.pickPin = null;
    this.map?.getCanvas().style.setProperty('cursor', at ? 'crosshair' : '');
    if (!at || !this.map) return;
    const el = document.createElement('div');
    el.className = 'm-pick';
    el.innerHTML = svg('pin', 40);
    this.pickPin = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, 5], draggable: true }).setLngLat([at.lng, at.lat]).addTo(this.map);
    this.pickPin.on('dragend', () => { const p = this.pickPin!.getLngLat(); this.on.picked({ lat: p.lat, lng: p.lng }); });
    this.showPoint(at);
  }

  stop(): void { this.dead = true; if (this.frame !== null) cancelAnimationFrame(this.frame); this.map?.remove(); this.map = null; }
}
