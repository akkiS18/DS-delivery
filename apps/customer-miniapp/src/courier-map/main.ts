/**
 * DS Kuryer K8 (owner 2026-12-05): read-only live map of couriers for the DS Admin app ("Kuryerlar > Xarita"). Bridge:
 *   app -> page: window.dsCourierMap.load(jsonString)  ({couriers:[{id,name,state,lat,lng,ageSec,orders}], zones:[{name,polygon}]})
 *               window.dsCourierMap.move(courierId, lat, lng)   (a point from the live socket, between two lists)
 *               window.dsCourierMap.focus(courierId)
 *   page -> app: DSCourierMapBridge.ready(), DSCourierMapBridge.select(courierId)   (a tapped marker)
 * The page never calls the API and holds no token: the app polls the server and pushes the data here. ?demo=1 shows sample couriers.
 */
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { layers, namedFlavor } from '@protomaps/basemaps';
import { PMTiles, Protocol } from 'pmtiles';
import type { FeatureCollection } from 'geojson';
import { MAP_BOUNDS, MAP_FILE, TOWN_CENTER } from '../lib/mapConfig';
import { Glider } from '../lib/glide';
import { LiveSpots } from '../lib/liveSpots';
import { BufferSource, loadWholeFile } from '../lib/mapSource';
import { parseBoard, markerLabel, isStale, type BoardInput } from './board';
import './courier-map.css';

interface Bridge { ready(): void; select(id: string): void }
declare global {
  interface Window {
    DSCourierMapBridge?: Bridge;
    dsCourierMap?: { load(json: string): void; move(id: string, lat: number, lng: number): void; focus(id: string): void };
  }
}

const bridge: Bridge | null = window.DSCourierMapBridge ?? null;
const emptyEl = document.getElementById('empty') as HTMLDivElement;
let map: maplibregl.Map | null = null;
let fitted = false;
let selectedId: string | null = null;
const markers = new Map<string, { marker: maplibregl.Marker; el: HTMLButtonElement; glider: Glider }>();
/** The dot is 15 px below the top of its button (6 px padding + half of 18 px): the button is lifted by that, so the dot stands on the point. */
const DOT_OFFSET: [number, number] = [0, -15];
/** The app sends positions every 5 s; a courier drives between two of them for that long instead of jumping. */
const GLIDE_MIN_MS = 800;
const GLIDE_MAX_MS = 6000;
const FRAME_MS = 30;
const spots = new LiveSpots();
let glideRaf: number | null = null;
let lastFrameMs = 0;

function glideFrame(): void {
  glideRaf = null;
  const now = performance.now();
  let busy = false;
  const draw = now - lastFrameMs >= FRAME_MS;
  if (draw) lastFrameMs = now;
  for (const { marker, glider } of markers.values()) {
    const done = glider.done(now);
    if (draw || done) {
      const p = glider.position(now);
      marker.setLngLat([p.lng, p.lat]);
    }
    if (!done) busy = true;
  }
  if (busy) glideRaf = window.requestAnimationFrame(glideFrame);
}
let zoneLabels: maplibregl.Marker[] = [];
let latest: BoardInput | null = null;

function buildStyle(key: string): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: { protomaps: { type: 'vector', url: `pmtiles://${key}`, attribution: '© OpenStreetMap contributors' } },
    layers: layers('protomaps', namedFlavor('light')).filter(l => l.type !== 'symbol') as unknown as maplibregl.StyleSpecification['layers'],
  };
}

function render(data: BoardInput): void {
  latest = data;
  const m = map;
  if (!m) return;
  const zonesFc: FeatureCollection = {
    type: 'FeatureCollection',
    features: data.zones.map(z => ({ type: 'Feature', properties: { name: z.name }, geometry: { type: 'Polygon', coordinates: [[...z.polygon, z.polygon[0]!].map(p => [p[1], p[0]])] } })),
  };
  (m.getSource('zones') as maplibregl.GeoJSONSource | undefined)?.setData(zonesFc);
  zoneLabels.forEach(x => x.remove());
  zoneLabels = data.zones.map(z => {
    const el = document.createElement('div');
    el.className = 'zlabel';
    el.textContent = z.name;
    const lat = z.polygon.reduce((s, p) => s + p[0], 0) / z.polygon.length;
    const lng = z.polygon.reduce((s, p) => s + p[1], 0) / z.polygon.length;
    return new maplibregl.Marker({ element: el }).setLngLat([lng, lat]).addTo(m);
  });

  const now = performance.now();
  const seen = new Set<string>();
  for (const c of data.couriers) {
    seen.add(c.id);
    let entry = markers.get(c.id);
    if (!entry) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'cm';
      el.innerHTML = '<i></i><span></span>';
      el.addEventListener('click', ev => { ev.stopPropagation(); select(c.id, true); });
      const marker = new maplibregl.Marker({ element: el, anchor: 'top', offset: DOT_OFFSET, subpixelPositioning: true }).setLngLat([c.lng, c.lat]).addTo(m);
      entry = { marker, el, glider: new Glider({ lat: c.lat, lng: c.lng }, now, GLIDE_MIN_MS, GLIDE_MAX_MS) };
      markers.set(c.id, entry);
    }
    entry.glider.push(spots.pick(c.id, { lat: c.lat, lng: c.lng }, now), null, now);
    entry.el.dataset.state = c.state;
    entry.el.classList.toggle('stale', isStale(c));
    entry.el.classList.toggle('sel', c.id === selectedId);
    entry.el.querySelector('span')!.textContent = markerLabel(c);
    entry.el.setAttribute('aria-label', markerLabel(c));
  }
  for (const [id, e] of markers) if (!seen.has(id)) { e.marker.remove(); markers.delete(id); }
  if (glideRaf === null) glideRaf = window.requestAnimationFrame(glideFrame);
  emptyEl.hidden = data.couriers.length > 0;

  if (!fitted) {
    const pts: Array<[number, number]> = data.couriers.length
      ? data.couriers.map(c => [c.lng, c.lat])
      : data.zones.flatMap(z => z.polygon.map(p => [p[1], p[0]] as [number, number]));
    if (pts.length) {
      fitted = true;
      const lngs = pts.map(p => p[0]), lats = pts.map(p => p[1]);
      m.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 56, duration: 0, maxZoom: 16 });
    }
  }
}

function select(id: string, fromTap: boolean): void {
  selectedId = id;
  for (const [cid, e] of markers) e.el.classList.toggle('sel', cid === id);
  const c = latest?.couriers.find(x => x.id === id);
  if (c && map) map.easeTo({ center: [c.lng, c.lat], zoom: Math.max(map.getZoom(), 15), duration: 400 });
  if (fromTap) bridge?.select(id);
}

function demoData(): BoardInput {
  const t = TOWN_CENTER;
  return parseBoard(JSON.stringify({
    couriers: [
      { id: 'a', name: 'Aziz', state: 'DELIVERING', lat: t.lat + 0.004, lng: t.lng + 0.003, ageSec: 4, orders: 2 },
      { id: 'b', name: 'Bekzod', state: 'ONLINE', lat: t.lat - 0.003, lng: t.lng - 0.004, ageSec: 12, orders: 0 },
      { id: 'c', name: 'Dilshod', state: 'GPS_STALE', lat: t.lat + 0.001, lng: t.lng - 0.008, ageSec: 400, orders: 0 },
    ],
    zones: [{ name: 'Markaz', polygon: [[t.lat + 0.01, t.lng - 0.01], [t.lat + 0.01, t.lng + 0.01], [t.lat - 0.01, t.lng + 0.01], [t.lat - 0.01, t.lng - 0.01]] }],
  }))!;
}

window.dsCourierMap = {
  load(json: string) { const d = parseBoard(json); if (d) render(d); },
  move(id: string, lat: number, lng: number) {
    const now = performance.now();
    const entry = markers.get(id);
    if (!spots.hear(id, lat, lng, now) || !entry) return;
    entry.glider.push({ lat, lng }, null, now);
    entry.el.classList.remove('stale');
    if (glideRaf === null) glideRaf = window.requestAnimationFrame(glideFrame);
  },
  focus(id: string) { select(id, false); },
};

async function start(): Promise<void> {
  try {
    maplibregl.setWorkerUrl(new URL(workerUrl, document.baseURI).href);
    const protocol = new Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);
    const url = new URL(MAP_FILE, document.baseURI).href;
    const archive = new PMTiles(new BufferSource(url, await loadWholeFile(url)));
    await archive.getHeader();
    protocol.add(archive);
    map = new maplibregl.Map({
      container: 'map', style: buildStyle(url),
      center: [TOWN_CENTER.lng, TOWN_CENTER.lat], zoom: 13, minZoom: 10, maxZoom: 18,
      maxBounds: [[MAP_BOUNDS[0], MAP_BOUNDS[1]], [MAP_BOUNDS[2], MAP_BOUNDS[3]]],
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, touchPitch: false,
    });
    map.touchZoomRotate.disableRotation();
    map.on('error', e => console.warn('[courier-map] map error', e.error));
    map.on('load', () => {
      const m = map!;
      m.addSource('zones', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'zones-fill', type: 'fill', source: 'zones', paint: { 'fill-color': '#4A4F5C', 'fill-opacity': 0.06 } });
      m.addLayer({ id: 'zones-line', type: 'line', source: 'zones', paint: { 'line-color': '#4A4F5C', 'line-width': 1.5, 'line-opacity': 0.6 } });
      if (latest) render(latest);
      if (bridge) bridge.ready(); else render(demoData());
    });
  } catch (err) {
    console.warn('[courier-map] map unavailable', err);
    (document.getElementById('fail') as HTMLDivElement).hidden = false;
  }
}

void start();
