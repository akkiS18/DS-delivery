/**
 * DS Kuryer K1: zone and restaurant-point editor. The DS Admin app opens this page in a WebView and talks to it through a small bridge:
 *   app -> page: window.dsZoneEditor.load(jsonString), window.dsZoneEditor.setBusy(boolean)
 *   page -> app: DSZoneBridge.ready(), DSZoneBridge.save(jsonString)  ({kind:'zone', points:[[lat,lng],...]} or {kind:'point', lat, lng})
 * The page never calls the API and holds no token: the app saves, and the server checks every rule again. Without the bridge (?demo=1 in a
 * browser) it runs on sample zones so it can be tried on a computer.
 */
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { layers, namedFlavor } from '@protomaps/basemaps';
import { PMTiles, Protocol } from 'pmtiles';
import { MAP_BOUNDS, MAP_FILE, TOWN_CENTER } from '../lib/mapConfig';
import { BufferSource, loadWholeFile } from '../lib/mapSource';
import {
  History, insertAfter, labelPoint, parseInput, pointStatus, roundLatLng, shapeStatus, snapTo, type EditorInput, type ShapeStatus,
} from './editor';
import type { Feature, FeatureCollection } from 'geojson';
import type { LatLng } from './geo';
import './zone-editor.css';

interface Bridge { ready(): void; save(json: string): void }
declare global {
  interface Window {
    DSZoneBridge?: Bridge;
    dsZoneEditor?: { load(json: string): void; setBusy(busy: boolean): void };
  }
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const statusEl = $<HTMLDivElement>('status');
const hintEl = $<HTMLDivElement>('hint');
const saveBtn = $<HTMLButtonElement>('save');
const undoBtn = $<HTMLButtonElement>('undo');
const delBtn = $<HTMLButtonElement>('del');
const clearBtn = $<HTMLButtonElement>('clear');
const toolsEl = $<HTMLDivElement>('tools');

const bridge: Bridge | null = window.DSZoneBridge ?? null;
const demo = !bridge;

let map: maplibregl.Map | null = null;
let input: EditorInput | null = null;
let history = new History();
let selected: number | null = null;
let point: LatLng | null = null;
let busy = false;
let lastDragEnd = 0;
let vertexMarkers: maplibregl.Marker[] = [];
let pointMarker: maplibregl.Marker | null = null;
let staticMarkers: maplibregl.Marker[] = [];

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
const ring = (poly: readonly LatLng[]): number[][] => [...poly, poly[0]!].map(p => [p[1], p[0]]);
const polygonFeature = (poly: readonly LatLng[], props: Record<string, unknown> = {}): Feature => ({
  type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [ring(poly)] },
});

function css(name: string): string { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#4F5BD5'; }

function buildStyle(key: string): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: { protomaps: { type: 'vector', url: `pmtiles://${key}`, attribution: '© OpenStreetMap contributors' } },
    layers: layers('protomaps', namedFlavor('light')).filter(l => l.type !== 'symbol') as unknown as maplibregl.StyleSpecification['layers'],
  };
}

function setStatus(s: ShapeStatus | null): void {
  statusEl.textContent = s?.text ?? '';
  statusEl.dataset.tone = s?.tone ?? '';
  saveBtn.disabled = busy || !s?.canSave;
}

function others(): EditorInput['zones'] {
  return input ? input.zones.filter(z => z.id !== input!.editZoneId) : [];
}

/** Every corner of every other zone, in screen pixels: what a tap or a dragged corner snaps to. */
function snapCandidates(): Array<{ at: { x: number; y: number }; point: LatLng }> {
  if (!map) return [];
  return others().flatMap(z => z.polygon.map(p => ({ at: map!.project([p[1], p[0]]), point: p })));
}

function placeAt(lngLat: maplibregl.LngLat): LatLng {
  const screen = map!.project(lngLat);
  return snapTo(screen, snapCandidates()) ?? roundLatLng([lngLat.lat, lngLat.lng]);
}

// ---------------------------------------------------------------- drawing

function drawOthers(): void {
  if (!map || !input) return;
  const zs = others();
  (map.getSource('others') as maplibregl.GeoJSONSource).setData({
    type: 'FeatureCollection', features: zs.filter(z => z.polygon.length >= 3).map(z => polygonFeature(z.polygon, { id: z.id, active: z.isActive })),
  });
  staticMarkers.forEach(m => m.remove());
  staticMarkers = [];
  for (const z of input.zones) {
    if (input.mode === 'zone' && z.id === input.editZoneId) continue;
    const at = labelPoint(z.polygon);
    if (!at) continue;
    const el = document.createElement('div');
    el.className = z.isActive ? 'zlabel' : 'zlabel off';
    el.textContent = z.isActive ? z.name : `${z.name} (öçiq)`;
    staticMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([at[1], at[0]]).addTo(map));
  }
  for (const r of input.restaurants) {
    if (r.lat === null || r.lng === null) continue;
    if (input.mode === 'point' && r.id === input.pointRestaurantId) continue;
    const el = document.createElement('div');
    el.className = 'rest';
    const dot = document.createElement('i');
    const label = document.createElement('span'); label.textContent = r.name;
    el.append(dot, label);
    staticMarkers.push(new maplibregl.Marker({ element: el, anchor: 'top' }).setLngLat([r.lng, r.lat]).addTo(map));
  }
}

function drawZone(): void {
  if (!map || !input) return;
  const pts = history.points;
  const status = shapeStatus(pts, others());
  const features: Feature[] = [];
  if (pts.length >= 3) features.push(polygonFeature(pts));
  else if (pts.length === 2) features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts.map(p => [p[1], p[0]]) } });
  (map.getSource('edit') as maplibregl.GeoJSONSource).setData({ type: 'FeatureCollection', features });
  const overlap = status.overlapZoneId ? input.zones.find(z => z.id === status.overlapZoneId) : undefined;
  (map.getSource('overlap') as maplibregl.GeoJSONSource).setData(overlap ? { type: 'FeatureCollection', features: [polygonFeature(overlap.polygon)] } : EMPTY);

  vertexMarkers.forEach(m => m.remove());
  vertexMarkers = pts.map((p, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = i === selected ? 'vx sel' : 'vx';
    el.setAttribute('aria-label', `${i + 1}-nuqta`);
    el.addEventListener('click', ev => { ev.stopPropagation(); selected = i; drawZone(); });
    const m = new maplibregl.Marker({ element: el, draggable: !busy }).setLngLat([p[1], p[0]]).addTo(map!);
    m.on('dragstart', () => { selected = i; el.classList.add('sel'); });
    m.on('dragend', () => {
      lastDragEnd = Date.now();
      const next = [...history.points];
      next[i] = placeAt(m.getLngLat());
      history.set(next);
      drawZone();
    });
    return m;
  });
  undoBtn.disabled = busy || !history.canUndo;
  delBtn.disabled = busy || selected === null || pts.length === 0;
  clearBtn.disabled = busy || pts.length === 0;
  setStatus(status);
}

function drawPoint(): void {
  if (!map || !input) return;
  if (point && !pointMarker) {
    const el = document.createElement('div');
    el.className = 'pin';
    pointMarker = new maplibregl.Marker({ element: el, draggable: true, anchor: 'bottom' }).setLngLat([point[1], point[0]]).addTo(map);
    pointMarker.on('dragend', () => {
      lastDragEnd = Date.now();
      const ll = pointMarker!.getLngLat();
      point = roundLatLng([ll.lat, ll.lng]);
      drawPoint();
    });
  }
  if (point && pointMarker) pointMarker.setLngLat([point[1], point[0]]).setDraggable(!busy); // what is being saved must not move
  setStatus(point ? input.pointFor === 'customer' ? { canSave: true, tone: 'ok', text: 'Yangi manzil şu yerda bölsa, «Tanlaş»ni bosing.' } : pointStatus(point, input.zones) : { canSave: false, tone: 'warn', text: input.pointFor === 'customer' ? 'Yangi manzilga bosing.' : 'Restoran turgan joyga bosing.' });
}

function redraw(): void {
  if (!input) return;
  if (input.mode === 'zone') drawZone(); else drawPoint();
}

function fitView(): void {
  if (!map || !input) return;
  const pts: LatLng[] = [];
  if (input.mode === 'zone') {
    const own = input.zones.find(z => z.id === input!.editZoneId);
    pts.push(...(own ? own.polygon : input.zones.flatMap(z => z.polygon)));
  } else if (point) pts.push(point);
  if (pts.length === 0) { map.jumpTo({ center: [TOWN_CENTER.lng, TOWN_CENTER.lat], zoom: 14 }); return; }
  if (pts.length === 1) { map.jumpTo({ center: [pts[0]![1], pts[0]![0]], zoom: 17 }); return; }
  const lats = pts.map(p => p[0]), lngs = pts.map(p => p[1]);
  map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 48, duration: 0, maxZoom: 17 });
}

// ---------------------------------------------------------------- the app's calls

function load(json: string): void {
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { raw = null; }
  const next = parseInput(raw);
  if (!next) { setStatus({ canSave: false, tone: 'bad', text: 'Ma’lumot notöğri keldi. Oynani yopib qayta oçing.' }); return; }
  input = next;
  selected = null;
  pointMarker?.remove(); pointMarker = null;
  const own = next.zones.find(z => z.id === next.editZoneId);
  history = new History(own ? own.polygon.map(p => [p[0], p[1]] as LatLng) : []);
  const r = next.restaurants.find(x => x.id === next.pointRestaurantId);
  point = r && r.lat !== null && r.lng !== null ? [r.lat, r.lng] : null;
  toolsEl.hidden = next.mode !== 'zone';
  hintEl.textContent = next.mode === 'zone'
    ? 'Xaritaga bosib burçak qöying, burçakni surib köçiring. Qöşni zona burçagiga yaqin bosilsa, unga yopişadi.'
    : next.pointFor === 'customer' ? 'Mijoz aytgan yangi joyga bosing yoki belgini suring.'
    : `${r?.name ?? 'Restoran'}: oşxona turgan joyga bosing yoki belgini suring.`;
  saveBtn.textContent = next.pointFor === 'customer' ? 'Tanlaş' : 'Saqlaş';
  drawOthers();
  redraw();
  fitView();
}

function setBusy(b: boolean): void {
  busy = b;
  saveBtn.textContent = b ? 'Saqlanmoqda…' : input?.pointFor === 'customer' ? 'Tanlaş' : 'Saqlaş';
  redraw();
}

window.dsZoneEditor = { load, setBusy };

// ---------------------------------------------------------------- buttons and taps

function onTap(e: maplibregl.MapMouseEvent): void {
  if (!input || busy || Date.now() - lastDragEnd < 350) return;
  if (input.mode === 'zone') {
    const r = insertAfter(history.points, selected, placeAt(e.lngLat));
    history.set(r.points);
    selected = r.index;
  } else {
    point = roundLatLng([e.lngLat.lat, e.lngLat.lng]);
  }
  redraw();
}

undoBtn.addEventListener('click', () => { history.undo(); selected = null; redraw(); });
delBtn.addEventListener('click', () => {
  if (selected === null) return;
  const next = history.points.filter((_, i) => i !== selected);
  history.set(next);
  selected = next.length ? Math.min(selected, next.length - 1) : null;
  redraw();
});
clearBtn.addEventListener('click', () => { history.set([]); selected = null; redraw(); });
saveBtn.addEventListener('click', () => {
  if (!input || busy || saveBtn.disabled) return;
  const body = input.mode === 'zone' ? { kind: 'zone', points: history.points } : { kind: 'point', lat: point![0], lng: point![1] };
  if (bridge) { bridge.save(JSON.stringify(body)); return; }
  // Demo: nothing is sent anywhere; the page only shows what the app would receive.
  setStatus({ canSave: true, tone: 'ok', text: `Demo: ilovaga yuboriladi — ${input.mode === 'zone' ? `${history.points.length} nuqta` : `${point![0]}, ${point![1]}`}` });
  console.info('[zone-editor demo] save', JSON.stringify(body));
});

// ---------------------------------------------------------------- start

function demoData(): string {
  const sq = (lat: number, lng: number, d: number): LatLng[] => [[lat, lng], [lat, Number((lng + d).toFixed(6))], [Number((lat + d).toFixed(6)), Number((lng + d).toFixed(6))], [Number((lat + d).toFixed(6)), lng]];
  const mode = new URLSearchParams(location.search).get('mode') === 'point' ? 'point' : 'zone';
  return JSON.stringify({
    mode,
    zones: [
      { id: 'demo-a', name: 'Markaz', isActive: true, polygon: sq(40.026, 65.66, 0.008) },
      { id: 'demo-b', name: 'Şimol', isActive: true, polygon: sq(40.034, 65.66, 0.008) },
    ],
    restaurants: [{ id: 'demo-r', name: 'Sifat Food', lat: 40.0304, lng: 65.6672 }],
    editZoneId: null,
    pointRestaurantId: mode === 'point' ? 'demo-r' : null,
  });
}

async function start(): Promise<void> {
  setStatus({ canSave: false, tone: 'warn', text: 'Xarita yuklanmoqda…' });
  for (const b of [undoBtn, delBtn, clearBtn]) b.disabled = true; // taps and buttons do nothing until the map is there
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
      center: [TOWN_CENTER.lng, TOWN_CENTER.lat], zoom: 14, minZoom: 11, maxZoom: 19,
      maxBounds: [[MAP_BOUNDS[0], MAP_BOUNDS[1]], [MAP_BOUNDS[2], MAP_BOUNDS[3]]],
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, touchPitch: false, doubleClickZoom: false,
    });
    map.touchZoomRotate.disableRotation();
    map.on('error', e => console.warn('[zone-editor] map error', e.error));
    map.on('click', onTap);
    map.on('load', () => {
      const m = map!;
      const accent = css('--map-accent'), urgent = css('--map-urgent'), neutral = css('--map-neutral');
      m.addSource('others', { type: 'geojson', data: EMPTY });
      m.addSource('overlap', { type: 'geojson', data: EMPTY });
      m.addSource('edit', { type: 'geojson', data: EMPTY });
      m.addLayer({ id: 'others-fill', type: 'fill', source: 'others', paint: { 'fill-color': neutral, 'fill-opacity': ['case', ['get', 'active'], 0.12, 0.05] } });
      m.addLayer({ id: 'others-line', type: 'line', source: 'others', filter: ['==', ['get', 'active'], true], paint: { 'line-color': neutral, 'line-width': 2 } });
      m.addLayer({ id: 'others-line-off', type: 'line', source: 'others', filter: ['==', ['get', 'active'], false], paint: { 'line-color': neutral, 'line-width': 2, 'line-dasharray': [2, 2] } });
      m.addLayer({ id: 'overlap-fill', type: 'fill', source: 'overlap', paint: { 'fill-color': urgent, 'fill-opacity': 0.3 } });
      m.addLayer({ id: 'edit-fill', type: 'fill', source: 'edit', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': accent, 'fill-opacity': 0.22 } });
      m.addLayer({ id: 'edit-line', type: 'line', source: 'edit', paint: { 'line-color': accent, 'line-width': 3 } });
      setStatus(null);
      if (bridge) bridge.ready(); else load(demoData());
    });
  } catch (err) {
    console.warn('[zone-editor] map unavailable', err);
    $('fail').hidden = false;
    setStatus({ canSave: false, tone: 'bad', text: 'Xarita oçilmadi.' });
  }
}

void start();
if (demo) document.documentElement.dataset.demo = '1';
