import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { layers, namedFlavor } from '@protomaps/basemaps';
import { PMTiles, Protocol } from 'pmtiles';
import type { Feature, FeatureCollection, LineString } from 'geojson';
import { MAP_BOUNDS, MAP_FILE, TOWN_CENTER } from '../lib/mapConfig';
import { Glider } from '../lib/glide';
import { computeLabelLayout, nameStaysNear, overlapArea, type Rect } from '../lib/mapLabels';
import { BufferSource, loadWholeFile } from '../lib/mapSource';
import {
  mergePlaces,
  parseServerLandmarks,
  placeColor,
  placeIconPath,
  placePriority,
  visiblePlacesForZoom,
  type MapPlace,
  type PlacesFile,
  type ServerLandmarkInput,
} from './places';
import {
  estimateEtaMinutes,
  haversineMeters,
  pointToPolylineDistanceM,
  remainingRouteDistanceM,
  RoadIndex,
  type LatLng,
  type RoadGraph,
  type RouteResult,
  type TransportMode,
} from './router';
import {
  OFF_ROUTE_THRESHOLD_M,
  parseRouteInput,
  resolveRoutePlan,
  type CourierRouteInput,
  type ResolvedRoutePlan,
  type RoutePinSpec,
} from './state';
import './courier-route.css';

interface Bridge {
  ready(): void;
  failed(reason: string): void;
  selectDelivery(deliveryId: string): void;
  routeStats(json: string): void;
  followChanged(following: boolean): void;
  /** "Manzil o'zgardi": the place under the pin after the map stopped moving. */
  picked?(lat: number, lng: number): void;
}

declare global {
  interface Window {
    DSCourierRouteBridge?: Bridge;
    dsCourierRoute?: {
      update(json: string): void;
      recenter(): void;
      fitRoute(): void;
      setSatellite(on: boolean): void;
      setLandmarks(json: string): void;
      /** Choosing a new address: a pin stands still in the free part of the map and the map moves under it. */
      setPick(on: boolean, lat?: number | null, lng?: number | null): void;
    };
  }
}

const ROADS_FILE = 'map/paxtachi-roads.json';
const PLACES_FILE = 'map/paxtachi-places.json';
const REROUTE_THROTTLE_MS = 2000;
const SVG_NS = 'http://www.w3.org/2000/svg';

const bridge: Bridge | null = window.DSCourierRouteBridge ?? null;
const labelsEl = document.getElementById('place-labels') as HTMLDivElement;
const pickEl = document.getElementById('pick-pin') as HTMLDivElement;
let picking = false;

let map: maplibregl.Map | null = null;
let mapLoaded = false;
let roadIndex: RoadIndex | null = null;
let latestInput: CourierRouteInput | null = null;
let following = true;
let satellite = false;
let lastTargetKey = '';
let lastModeKey = '';

/** Where the courier is drawn right now, between two GPS points. */
let glider: Glider | null = null;
let glideRaf: number | null = null;
let lastFrameMs = 0;
/** overview: the whole route is shown; follow: the camera rides with the courier; free: the courier moved the map with a finger. */
let camera: 'overview' | 'follow' | 'free' = 'overview';
let overviewUntilMs = 0;
let easeUntilMs = 0;
let followInsetPx = -1;
/** A finger is on the map: moving the camera now would cancel the drag that is starting. */
let touching = false;
/** A move is drawn for as long as the points are apart (about 1 s while delivering, 10 s while waiting), but never longer than this. */
const GLIDE_MIN_MS = 700;
const GLIDE_MAX_MS = 4000;
const FRAME_MS = 30;
const OVERVIEW_MS = 4000;

let basePlaces: MapPlace[] = [];
let liveLandmarks: ServerLandmarkInput[] = [];
let mergedPlaces: MapPlace[] = [];
let labelRaf: number | null = null;

let cachedRoute: {
  key: string;
  mode: TransportMode;
  result: RouteResult;
  computedAtMs: number;
} | null = null;

let courierMarker: maplibregl.Marker | null = null;
let courierConeEl: SVGSVGElement | null = null;
let courierArrowEl: SVGSVGElement | null = null;
let etaMarker: maplibregl.Marker | null = null;
let etaEl: HTMLDivElement | null = null;
const pinMarkers = new Map<string, { marker: maplibregl.Marker; key: string }>();

function emptyFc(): FeatureCollection {
  return { type: 'FeatureCollection', features: [] };
}

function lineFc(lines: [number, number][][]): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = lines
    .filter(c => c.length >= 2)
    .map(coordinates => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates },
    }));
  return { type: 'FeatureCollection', features };
}

/** Uber / Yandex Pro inspired light cartography palette over Protomaps vector tiles. */
function buildStyle(key: string): maplibregl.StyleSpecification {
  const base = namedFlavor('light');
  const proFlavor = {
    ...base,
    background: '#EDF1F5',
    earth: '#EDF1F5',
    park_a: '#D2EEDB',
    park_b: '#C8EAD4',
    wood_a: '#CFEAD9',
    wood_b: '#C4E4D0',
    scrub_a: '#DCEEE2',
    scrub_b: '#D4E8DA',
    hospital: '#FCE7EA',
    school: '#E7EEFC',
    industrial: '#E5E9F0',
    pedestrian: '#E8EDF3',
    buildings: '#DFE6EE',
    water: '#B9DDFE',
    highway: '#FDE68A',
    highway_casing_early: '#D97706',
    highway_casing_late: '#D97706',
    bridges_highway: '#FDE68A',
    bridges_highway_casing: '#D97706',
    major: '#FFFFFF',
    major_casing_early: '#C5D0DD',
    major_casing_late: '#C5D0DD',
    bridges_major: '#FFFFFF',
    bridges_major_casing: '#C5D0DD',
    minor_a: '#FFFFFF',
    minor_b: '#FFFFFF',
    minor_casing: '#D5DEE8',
    bridges_minor: '#FFFFFF',
    bridges_minor_casing: '#D5DEE8',
    minor_service: '#F8FAFC',
    minor_service_casing: '#DCE3EC',
    link: '#FEF3C7',
    link_casing: '#D97706',
    railway: '#94A3B8',
  };
  const vectorLayers = layers('protomaps', proFlavor)
    .filter(l => l.type !== 'symbol') as unknown as maplibregl.StyleSpecification['layers'];

  return {
    version: 8,
    sources: {
      protomaps: { type: 'vector', url: `pmtiles://${key}`, attribution: '© OpenStreetMap contributors' },
      esri: {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        maxzoom: 17,
        attribution: '© Esri, Maxar',
      },
    },
    layers: [
      ...vectorLayers,
      { id: 'esri-sat', type: 'raster', source: 'esri', layout: { visibility: 'none' } },
    ],
  };
}

function registerChevronImage(m: maplibregl.Map): void {
  if (m.hasImage('route-chevron')) return;
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(5, 3.5);
  ctx.lineTo(11, 8);
  ctx.lineTo(5, 12.5);
  ctx.stroke();
  const imgData = ctx.getImageData(0, 0, size, size);
  m.addImage('route-chevron', { width: size, height: size, data: imgData.data });
}

function applySatellite(on: boolean): void {
  satellite = on;
  document.documentElement.dataset.sat = on ? '1' : '0';
  const satBtn = document.getElementById('demo-sat') as HTMLButtonElement | null;
  if (satBtn) satBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  if (map?.getLayer('esri-sat')) {
    map.setLayoutProperty('esri-sat', 'visibility', on ? 'visible' : 'none');
  }
}

function setSourceData(sourceId: string, data: FeatureCollection): void {
  const src = map?.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
  src?.setData(data);
}

function makeBadgeSvg(pathD: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '10');
  svg.setAttribute('height', '10');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.4');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', pathD);
  svg.appendChild(p);
  return svg;
}

function placeIconEl(place: MapPlace): HTMLElement | null {
  if (place.tier !== 'ds' && place.tier !== 'poi') return null;
  const el = document.createElement(place.tier === 'ds' ? 'span' : 'i');
  el.className = place.tier === 'ds' ? 'pl-badge' : 'pl-dot';
  el.style.background = placeColor(place.kind);
  if (place.tier === 'ds') el.appendChild(makeBadgeSvg(placeIconPath(place.kind)));
  return el;
}

const NAME_FONT: Record<MapPlace['tier'], string> = { town: '800 12px', ds: '700 11px', poi: '600 10.5px', street: '600 10px' };
const nameWidths = new Map<string, number>();
let measureCtx: CanvasRenderingContext2D | null = null;

/** The real width of a name: with a guessed (wider) one the name stood 20-30 px away from its icon. */
function nameWidth(p: MapPlace): number {
  const key = `${p.tier}|${p.name}`;
  const hit = nameWidths.get(key);
  if (hit !== undefined) return hit;
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return Math.min(168, p.name.length * 7);
  measureCtx.font = `${NAME_FONT[p.tier]} ${getComputedStyle(document.body).fontFamily}`;
  const text = p.tier === 'town' ? p.name.toUpperCase() : p.name;
  const spacing = p.tier === 'town' ? text.length * 0.96 : 0;
  const w = Math.min(168, Math.ceil(measureCtx.measureText(text).width + spacing) + 2);
  nameWidths.set(key, w);
  return w;
}

function renderPlaceLabels(): void {
  const m = map;
  if (!m || !mapLoaded || mergedPlaces.length === 0) {
    labelsEl.replaceChildren();
    return;
  }
  const canvas = m.getContainer();
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  const zoom = m.getZoom();
  const tierFiltered = visiblePlacesForZoom(mergedPlaces, zoom);
  if (tierFiltered.length === 0) {
    labelsEl.replaceChildren();
    return;
  }

  const bounds = m.getBounds();
  const west = bounds.getWest() - 0.01;
  const east = bounds.getEast() + 0.01;
  const south = bounds.getSouth() - 0.01;
  const north = bounds.getNorth() + 0.01;

  const cx = width / 2;
  const cy = height / 2;
  const byId = new Map<string, MapPlace>();
  const inputs = [];
  for (const p of tierFiltered) {
    if (p.lng < west || p.lng > east || p.lat < south || p.lat > north) continue;
    const pt = m.project([p.lng, p.lat]);
    byId.set(p.id, p);
    inputs.push({
      id: p.id,
      x: pt.x,
      y: pt.y,
      text: p.name,
      width: nameWidth(p),
      priority: placePriority(p, Math.hypot(pt.x - cx, pt.y - cy)),
    });
  }

  // Pins and the minutes bubble lie above the places, so no place is drawn half under them.
  const obstacles: Rect[] = [...pinMarkers.values()].map(p => p.marker.getElement()).concat(etaEl ?? []).map(el => el.getBoundingClientRect());
  const layout = computeLabelLayout(inputs, Math.max(zoom, 15.3), { width, height }, obstacles);
  const frag = document.createDocumentFragment();
  for (const placed of layout.placed) {
    const place = byId.get(placed.id);
    if (!place) continue;
    // The icon never leaves its point. A name without room beside it would seem to belong to another building, so it is left out (zoom in to see it).
    const box: Rect = { left: placed.x - 9, top: placed.y - 9, right: placed.x + 9, bottom: placed.y + 9 };
    if (obstacles.some(o => overlapArea(box, o) > 0)) continue;
    const icon = placeIconEl(place);
    if (icon) {
      icon.style.left = `${placed.x}px`;
      icon.style.top = `${placed.y}px`;
      frag.appendChild(icon);
    }
    if (!nameStaysNear(placed)) continue;
    const el = document.createElement('div');
    el.className = `pl-label ${place.tier}`;
    el.style.left = `${placed.left}px`;
    el.style.top = `${placed.top}px`;

    const span = document.createElement('span');
    span.className = 'pl-txt';
    span.textContent = place.name;
    el.appendChild(span);
    frag.appendChild(el);
  }
  labelsEl.replaceChildren(frag);
}

/** The zoom and centre the names were laid out for: while the map only slides, the whole layer slides with it. */
let labelView: { zoom: number; lng: number; lat: number; x: number; y: number } | null = null;
/** Names are laid out 48 px beyond the screen, so a slide shorter than this shows no empty edge. */
const LABEL_SLIDE_PX = 40;

function layoutPlaceLabels(): void {
  const m = map;
  if (!m) return;
  const c = m.getCenter();
  const pt = m.project(c);
  labelView = { zoom: m.getZoom(), lng: c.lng, lat: c.lat, x: pt.x, y: pt.y };
  labelsEl.style.transform = '';
  renderPlaceLabels();
}

function schedulePlaceLabels(): void {
  if (labelRaf !== null) return;
  labelRaf = window.requestAnimationFrame(() => {
    labelRaf = null;
    layoutPlaceLabels();
  });
}

/** Cheap while the camera rides with the courier: a new layout only after a longer slide or a zoom. */
function movePlaceLabels(): void {
  const m = map;
  if (!m || !labelView || Math.abs(m.getZoom() - labelView.zoom) > 0.001) {
    schedulePlaceLabels();
    return;
  }
  const pt = m.project([labelView.lng, labelView.lat]);
  const dx = pt.x - labelView.x;
  const dy = pt.y - labelView.y;
  labelsEl.style.transform = `translate(${dx}px, ${dy}px)`;
  if (Math.hypot(dx, dy) > LABEL_SLIDE_PX) schedulePlaceLabels();
}

function updateCourierMarker(courier: CourierRouteInput['courier']): void {
  const m = map;
  if (!m) return;
  if (!courier) {
    courierMarker?.remove();
    courierMarker = null;
    courierConeEl = null;
    courierArrowEl = null;
    glider = null;
    return;
  }
  const now = performance.now();
  const heading = typeof courier.bearing === 'number' && Number.isFinite(courier.bearing) ? courier.bearing : null;
  if (!courierMarker || !glider) {
    glider = new Glider({ lat: courier.lat, lng: courier.lng }, now, GLIDE_MIN_MS, GLIDE_MAX_MS, heading);
    const el = document.createElement('div');
    el.className = 'cr-puck';
    el.innerHTML =
      `<svg class="cr-puck-cone" viewBox="0 0 72 72" aria-hidden="true" hidden>` +
      `<defs><linearGradient id="cr-cone-grad" x1="0" y1="1" x2="0" y2="0">` +
      `<stop offset="0%" stop-color="#087F5B" stop-opacity="0.45"/>` +
      `<stop offset="100%" stop-color="#087F5B" stop-opacity="0"/>` +
      `</linearGradient></defs>` +
      `<path d="M36 36 L14 4 A34 34 0 0 1 58 4 Z" fill="url(#cr-cone-grad)"/>` +
      `</svg>` +
      `<span class="cr-puck-pulse"></span>` +
      `<span class="cr-puck-disc">` +
      `<svg class="cr-puck-arrow" viewBox="0 0 24 24" aria-hidden="true">` +
      `<path d="M12 3 L19 19 L12 15.5 L5 19 Z" fill="#087F5B" stroke="#064E3B" stroke-width="1" stroke-linejoin="round"/>` +
      `</svg>` +
      `</span>`;
    courierConeEl = el.querySelector('.cr-puck-cone');
    courierArrowEl = el.querySelector('.cr-puck-arrow');
    courierMarker = new maplibregl.Marker({ element: el, anchor: 'center', subpixelPositioning: true })
      .setLngLat([courier.lng, courier.lat])
      .addTo(m);
  } else {
    glider.push({ lat: courier.lat, lng: courier.lng }, heading, now);
  }
  drawCourier(now);
  startGlide();
}

function drawCourier(now: number): void {
  if (!glider || !courierMarker) return;
  const p = glider.position(now);
  courierMarker.setLngLat([p.lng, p.lat]);
  const deg = glider.angle(now);
  courierMarker.getElement().classList.toggle('no-dir', deg === null);
  if (courierConeEl) {
    courierConeEl.style.display = deg === null ? 'none' : 'block';
    courierConeEl.style.transform = `rotate(${(deg ?? 0).toFixed(1)}deg)`;
  }
  if (courierArrowEl) courierArrowEl.style.transform = `rotate(${(deg ?? 0).toFixed(1)}deg)`;
}

/** Runs only while something moves; a standing courier costs no battery. */
function startGlide(): void {
  if (glideRaf !== null) return;
  lastFrameMs = performance.now();
  glideRaf = window.requestAnimationFrame(glideFrame);
}

function glideFrame(): void {
  glideRaf = null;
  const m = map;
  if (!m || !glider || !courierMarker) return;
  const now = performance.now();
  const dt = now - lastFrameMs;
  if (dt < FRAME_MS) {
    glideRaf = window.requestAnimationFrame(glideFrame);
    return;
  }
  lastFrameMs = now;
  drawCourier(now);

  let cameraBusy = false;
  if (following && camera === 'follow' && !touching) {
    if (now < easeUntilMs) {
      cameraBusy = true;
    } else {
      const target = glider.position(now);
      const c = m.getCenter();
      const a = m.project(c);
      const b = m.project([target.lng, target.lat]);
      if (Math.hypot(b.x - a.x, b.y - a.y) > 0.5) {
        const k = 1 - Math.exp(-dt / 160);
        m.jumpTo({ center: [c.lng + (target.lng - c.lng) * k, c.lat + (target.lat - c.lat) * k] });
        cameraBusy = true;
      }
    }
  }
  if (cameraBusy || !glider.done(now)) glideRaf = window.requestAnimationFrame(glideFrame);
}

function pinDomKey(pin: RoutePinSpec, batchIndex: number | null): string {
  return `${pin.kind}|${pin.deliveryId}|${pin.orderCode}|${pin.label ?? ''}|${batchIndex ?? ''}`;
}

function makePinElement(pin: RoutePinSpec, batchIndex: number | null): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  const kindClass = pin.kind === 'restaurant' ? 'restaurant' : pin.kind;
  btn.className = `cr-pin ${kindClass}`;

  const labelText = pin.label?.trim() || (pin.orderCode ? `#${pin.orderCode}` : '');
  const fill =
    pin.kind === 'restaurant' ? '#D97706' : pin.kind === 'customer' ? '#DC2626' : '#475569';
  const innerSvg =
    batchIndex !== null
      ? `<text x="16" y="19" text-anchor="middle" font-size="13" font-weight="800" fill="#FFFFFF">${batchIndex}</text>`
      : pin.kind === 'restaurant'
        ? `<g transform="translate(8,6) scale(0.67)" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></g>`
        : `<g transform="translate(8,6) scale(0.67)" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></g>`;

  const dropSvg =
    `<svg class="cr-pin-drop" width="32" height="40" viewBox="0 0 32 40" aria-hidden="true">` +
    `<path d="M16 38 C5 27 1 19 1 13 A15 15 0 1 1 31 13 C31 19 27 27 16 38 Z" fill="${fill}" stroke="#FFFFFF" stroke-width="2.4"/>` +
    innerSvg +
    `</svg>`;

  btn.innerHTML =
    `${labelText ? '<span class="cr-pin-tag"></span>' : ''}` +
    dropSvg +
    `<span class="cr-pin-ground"></span>`;

  if (labelText) {
    btn.querySelector('.cr-pin-tag')!.textContent = labelText;
  }
  if (pin.kind === 'customer-secondary') {
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      bridge?.selectDelivery(pin.deliveryId);
    });
  }
  return btn;
}

function updatePins(pins: RoutePinSpec[]): void {
  const m = map;
  if (!m) return;
  const hasBatch = pins.some(p => p.kind === 'customer-secondary');
  let custOrder = 0;
  const keep = new Set<string>();
  for (const pin of pins) {
    const id = `${pin.kind}:${pin.deliveryId}`;
    keep.add(id);
    const batchIdx =
      hasBatch && (pin.kind === 'customer' || pin.kind === 'customer-secondary') ? ++custOrder : null;
    const key = pinDomKey(pin, batchIdx);
    const existing = pinMarkers.get(id);
    if (!existing || existing.key !== key) {
      existing?.marker.remove();
      const marker = new maplibregl.Marker({ element: makePinElement(pin, batchIdx), anchor: 'bottom' })
        .setLngLat([pin.lng, pin.lat])
        .addTo(m);
      pinMarkers.set(id, { marker, key });
    } else {
      existing.marker.setLngLat([pin.lng, pin.lat]);
    }
  }
  for (const [id, entry] of pinMarkers) {
    if (!keep.has(id)) {
      entry.marker.remove();
      pinMarkers.delete(id);
    }
  }
}

function computeLeg(from: LatLng, to: LatLng, mode: TransportMode): RouteResult {
  if (roadIndex) return roadIndex.route(from, to, mode);
  const d = Math.max(1, Math.round(haversineMeters(from, to)));
  return {
    coords: [
      [from.lng, from.lat],
      [to.lng, to.lat],
    ],
    distanceM: d,
    etaMin: estimateEtaMinutes(d, mode),
    fallbackStraight: true,
  };
}

function polylineMidpoint(coords: readonly [number, number][]): [number, number] | null {
  if (coords.length === 0) return null;
  if (coords.length === 1) return coords[0]!;
  let total = 0;
  const segLens: number[] = [];
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i]!;
    const b = coords[i + 1]!;
    const len = haversineMeters({ lat: a[1], lng: a[0] }, { lat: b[1], lng: b[0] });
    segLens.push(len);
    total += len;
  }
  if (total <= 1) return coords[Math.floor(coords.length / 2)]!;
  let target = total * 0.5;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i]!;
    if (target <= len) {
      const t = len > 0 ? target / len : 0;
      const a = coords[i]!;
      const b = coords[i + 1]!;
      return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    }
    target -= len;
  }
  return coords[coords.length - 1]!;
}

function formatBubbleDistance(meters: number): string {
  if (meters < 1000) {
    const rounded = Math.max(50, Math.round(meters / 50) * 50);
    return `${rounded} m`;
  }
  return `${(meters / 1000).toFixed(1)} km`;
}

function updateEtaBubble(mid: [number, number] | null, etaMin: number, distanceM: number): void {
  const m = map;
  if (!m || !mid) {
    etaMarker?.remove();
    etaMarker = null;
    etaEl = null;
    return;
  }
  if (!etaMarker) {
    const el = document.createElement('div');
    el.className = 'cr-eta-bubble';
    etaEl = el;
    etaMarker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(mid).addTo(m);
  } else {
    etaMarker.setLngLat(mid);
  }
  if (etaEl) {
    etaEl.textContent = `${etaMin} daq · ${formatBubbleDistance(distanceM)}`;
  }
}

function computeStatsAndEmit(plan: ResolvedRoutePlan, input: CourierRouteInput): void {
  if (!cachedRoute || !plan.primary) {
    updateEtaBubble(null, 0, 0);
    bridge?.routeStats('');
    return;
  }
  let distanceM = cachedRoute.result.distanceM;
  let etaMin = cachedRoute.result.etaMin;
  if (
    plan.mode === 'active' &&
    input.courier &&
    !cachedRoute.result.fallbackStraight &&
    pointToPolylineDistanceM(input.courier, cachedRoute.result.coords) <= OFF_ROUTE_THRESHOLD_M
  ) {
    let rem = remainingRouteDistanceM(input.courier, cachedRoute.result.coords);
    if (cachedRoute.result.lastMileEnd) {
      const [a, b] = cachedRoute.result.lastMileEnd;
      rem += haversineMeters({ lat: a[1], lng: a[0] }, { lat: b[1], lng: b[0] });
    }
    distanceM = Math.max(10, Math.round(rem));
    etaMin = estimateEtaMinutes(distanceM, input.transport);
  }

  const mid = polylineMidpoint(cachedRoute.result.coords);
  updateEtaBubble(mid, etaMin, distanceM);

  bridge?.routeStats(
    JSON.stringify({
      distanceM,
      etaMin,
      deliveryId: plan.targetDeliveryId,
      fallbackStraight: cachedRoute.result.fallbackStraight,
    }),
  );
}

function fitToRoute(plan: ResolvedRoutePlan, input: CourierRouteInput, duration = 450): void {
  const m = map;
  if (!m) return;
  camera = 'overview';
  overviewUntilMs = performance.now() + OVERVIEW_MS;
  const pts: [number, number][] = [];
  if (input.courier) pts.push([input.courier.lng, input.courier.lat]);
  for (const pin of plan.pins) pts.push([pin.lng, pin.lat]);
  if (cachedRoute) {
    for (const c of cachedRoute.result.coords) pts.push(c);
  }
  if (pts.length >= 2) {
    const bounds = new maplibregl.LngLatBounds(pts[0]!, pts[0]!);
    for (const p of pts.slice(1)) bounds.extend(p);
    const kept = m.getPadding();
    m.fitBounds(bounds, {
      // MapLibre adds this to the padding left from following the courier; without taking that off the route became tiny.
      padding: { top: 76 - (kept.top ?? 0), left: 46 - (kept.left ?? 0), right: 46 - (kept.right ?? 0), bottom: Math.max(54, input.bottomInsetPx + 36) - (kept.bottom ?? 0) },
      maxZoom: 16.5,
      duration,
    });
  } else if (pts.length === 1) {
    m.easeTo({
      center: pts[0]!,
      zoom: 15.8,
      padding: { top: 48, left: 16, right: 16, bottom: input.bottomInsetPx },
      duration,
    });
  }
}

function centerOnCourier(input: CourierRouteInput, duration = 450): void {
  const m = map;
  if (!m || !glider) return;
  const now = performance.now();
  const p = glider.position(now);
  camera = 'follow';
  followInsetPx = input.bottomInsetPx;
  easeUntilMs = now + duration + FRAME_MS;
  m.easeTo({
    center: [p.lng, p.lat],
    zoom: Math.max(m.getZoom(), 15.6),
    padding: { top: 48, left: 16, right: 16, bottom: input.bottomInsetPx },
    duration,
  });
  startGlide();
}

/** The overview of the route stays for a moment, then the camera rides with the courier. */
function keepFollowing(input: CourierRouteInput): void {
  if (touching) return;
  if (camera === 'overview' && performance.now() < overviewUntilMs) return;
  if (camera !== 'follow' || followInsetPx !== input.bottomInsetPx) centerOnCourier(input);
  else startGlide();
}

/** The tip of the pin: the middle of the map that the sheet leaves free. */
function pickAt(): [number, number] {
  const inset = latestInput?.bottomInsetPx ?? 0;
  return [window.innerWidth / 2, 48 + Math.max(60, window.innerHeight - 48 - inset) / 2];
}

function placePick(): void {
  if (!picking) return;
  const [x, y] = pickAt();
  pickEl.style.transform = `translate(${x}px, ${y}px)`;
}

/** The chosen place, whether the app has heard of it, and whether the page itself is moving the map right now. */
let pickLl: { lat: number; lng: number } | null = null;
let pickTold = false;
let pickSettling = false;

function tellPick(): void {
  if (!pickLl) return;
  pickTold = true;
  bridge?.picked?.(Number(pickLl.lat.toFixed(6)), Number(pickLl.lng.toFixed(6)));
}

/** The map stopped: the place under the pin is the choice. */
function reportPick(): void {
  if (!picking || !map || pickSettling) return;
  placePick();
  const ll = map.unproject(pickAt());
  pickLl = { lat: ll.lat, lng: ll.lng };
  tellPick();
}

/** Brings a place under the pin. */
function movePickTo(lat: number, lng: number, duration: number): void {
  if (!map) return;
  const [x, y] = pickAt();
  map.easeTo({
    center: [lng, lat], zoom: pickTold ? map.getZoom() : Math.max(map.getZoom(), 16.5), padding: { top: 0, left: 0, right: 0, bottom: 0 },
    offset: [x - window.innerWidth / 2, y - window.innerHeight / 2], duration,
  });
}

/** The sheet grew or shrank: the pin moves with it and the same place stays under it. The app is not told again, its price is still right. */
function keepPick(): void {
  placePick();
  if (touching || !pickLl) return;
  pickSettling = true;
  movePickTo(pickLl.lat, pickLl.lng, 0);
  pickSettling = false;
  if (!pickTold) tellPick();
}

/** The app or the "my place" button names the place. */
function choosePick(lat: number, lng: number): void {
  pickLl = { lat, lng };
  pickTold = false;
  movePickTo(lat, lng, 400);
}

function render(input: CourierRouteInput): void {
  const insetChanged = latestInput?.bottomInsetPx !== input.bottomInsetPx;
  latestInput = input;
  const m = map;
  if (!m || !mapLoaded) return;

  updateCourierMarker(input.courier);
  const plan = resolveRoutePlan(input);
  updatePins(plan.pins);

  const now = Date.now();
  const targetKey = plan.primary
    ? `${plan.mode}|${plan.targetDeliveryId ?? ''}|${plan.primary.kind}|${plan.primary.to.lat.toFixed(5)},${plan.primary.to.lng.toFixed(5)}`
    : `${plan.mode}|none`;

  if (!plan.primary) {
    cachedRoute = null;
    setSourceData('route-main', emptyFc());
    setSourceData('route-lastmile', emptyFc());
  } else {
    const targetChanged = cachedRoute === null || cachedRoute.key !== targetKey || cachedRoute.mode !== input.transport;
    const offRoute =
      plan.mode === 'active' &&
      input.courier !== null &&
      cachedRoute !== null &&
      now - cachedRoute.computedAtMs >= REROUTE_THROTTLE_MS &&
      (pointToPolylineDistanceM(input.courier, cachedRoute.result.coords) > OFF_ROUTE_THRESHOLD_M ||
        cachedRoute.result.fallbackStraight);

    if (targetChanged || offRoute) {
      const result = computeLeg(plan.primary.from, plan.primary.to, input.transport);
      cachedRoute = { key: targetKey, mode: input.transport, result, computedAtMs: now };
    }

    if (cachedRoute) {
      if (cachedRoute.result.fallbackStraight) {
        setSourceData('route-main', emptyFc());
        setSourceData('route-lastmile', lineFc([cachedRoute.result.coords]));
      } else {
        setSourceData('route-main', lineFc([cachedRoute.result.coords]));
        const lm: [number, number][][] = [];
        if (cachedRoute.result.lastMileStart) lm.push(cachedRoute.result.lastMileStart);
        if (cachedRoute.result.lastMileEnd) lm.push(cachedRoute.result.lastMileEnd);
        setSourceData('route-lastmile', lineFc(lm));
      }
    }
  }

  if (plan.preview) {
    const previewRes = computeLeg(plan.preview.from, plan.preview.to, input.transport);
    setSourceData('route-preview', lineFc([previewRes.coords]));
  } else {
    setSourceData('route-preview', emptyFc());
  }

  computeStatsAndEmit(plan, input);

  const modeKey = `${plan.mode}|${plan.targetDeliveryId ?? ''}|${input.offer?.id ?? ''}`;
  const isNewMode = modeKey !== lastModeKey || targetKey !== lastTargetKey;
  lastModeKey = modeKey;
  lastTargetKey = targetKey;
  // While a new address is being chosen only the finger moves the map; the pin follows the height of the sheet.
  if (picking) {
    if (insetChanged) keepPick();
    return;
  }

  if (plan.mode === 'offer') {
    if (isNewMode) fitToRoute(plan, input, 450);
  } else if (plan.mode === 'active') {
    if (isNewMode) {
      fitToRoute(plan, input, 450);
    } else if (following && input.courier) {
      keepFollowing(input);
    }
  } else if (following && input.courier) {
    if (isNewMode) centerOnCourier(input);
    else keepFollowing(input);
  }
}

window.dsCourierRoute = {
  update(json: string) {
    const parsed = parseRouteInput(json);
    // The app counts the sheet in screen pixels, the page in CSS pixels.
    if (parsed) render({ ...parsed, bottomInsetPx: Math.round(parsed.bottomInsetPx / (window.devicePixelRatio || 1)) });
  },
  setPick(on: boolean, lat?: number | null, lng?: number | null) {
    if (on === picking) return;
    picking = on;
    pickEl.hidden = !on;
    if (!on) { this.recenter(); return; }
    following = false;
    camera = 'free';
    placePick();
    pickLl = null;
    if (typeof lat === 'number' && typeof lng === 'number') choosePick(lat, lng);
    else reportPick();
  },
  recenter() {
    if (picking) {
      if (latestInput?.courier) choosePick(latestInput.courier.lat, latestInput.courier.lng);
      return;
    }
    following = true;
    bridge?.followChanged(true);
    if (latestInput) {
      if (latestInput.courier) centerOnCourier(latestInput, 400);
      else fitToRoute(resolveRoutePlan(latestInput), latestInput, 400);
    }
  },
  fitRoute() {
    if (picking) return;
    following = false;
    bridge?.followChanged(false);
    if (latestInput) fitToRoute(resolveRoutePlan(latestInput), latestInput, 450);
  },
  setSatellite(on: boolean) {
    applySatellite(Boolean(on));
  },
  setLandmarks(json: string) {
    liveLandmarks = parseServerLandmarks(json);
    mergedPlaces = mergePlaces(basePlaces, liveLandmarks);
    schedulePlaceLabels();
  },
};

function setupDemo(): void {
  const bar = document.getElementById('demo-bar') as HTMLDivElement;
  bar.hidden = false;
  const c = TOWN_CENTER;
  const samples: Record<string, CourierRouteInput> = {
    idle: {
      courier: { lat: c.lat, lng: c.lng, bearing: 45 },
      transport: 'MOTO',
      offer: null,
      activeDeliveries: [],
      selectedDeliveryId: null,
      bottomInsetPx: 140,
    },
    offer: {
      courier: { lat: c.lat + 0.002, lng: c.lng - 0.003, bearing: 135 },
      transport: 'MOTO',
      offer: {
        id: 'off-demo',
        orderCode: '1042',
        restaurant: { lat: c.lat, lng: c.lng, label: 'Ziyovuddin Osh' },
        customer: { lat: c.lat - 0.005, lng: c.lng - 0.011, label: '#1042' },
      },
      activeDeliveries: [],
      selectedDeliveryId: null,
      bottomInsetPx: 260,
    },
    assigned: {
      courier: { lat: c.lat + 0.0035, lng: c.lng + 0.004, bearing: 225 },
      transport: 'CAR',
      offer: null,
      activeDeliveries: [
        {
          id: 'd-demo-1',
          orderCode: '2018',
          status: 'ASSIGNED',
          restaurant: { lat: c.lat, lng: c.lng, label: 'Ziyovuddin Osh' },
          customer: { lat: c.lat - 0.006, lng: c.lng - 0.01, label: '#2018' },
        },
      ],
      selectedDeliveryId: null,
      bottomInsetPx: 220,
    },
    batch: {
      courier: { lat: c.lat, lng: c.lng, bearing: 190 },
      transport: 'MOTO',
      offer: null,
      activeDeliveries: [
        {
          id: 'd-demo-1',
          orderCode: '2018',
          status: 'PICKED_UP',
          restaurant: { lat: c.lat, lng: c.lng, label: 'Ziyovuddin Osh' },
          customer: { lat: c.lat - 0.004, lng: c.lng - 0.009, label: '#2018' },
        },
        {
          id: 'd-demo-2',
          orderCode: '2019',
          status: 'PICKED_UP',
          restaurant: { lat: c.lat, lng: c.lng, label: 'Ziyovuddin Osh' },
          customer: { lat: c.lat + 0.006, lng: c.lng + 0.008, label: '#2019' },
        },
      ],
      selectedDeliveryId: null,
      bottomInsetPx: 220,
    },
  };
  bar.querySelectorAll<HTMLButtonElement>('button[data-demo]').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.demo ?? 'idle';
      if (samples[k]) render(samples[k]!);
    });
  });
  const satBtn = document.getElementById('demo-sat') as HTMLButtonElement | null;
  satBtn?.addEventListener('click', () => applySatellite(!satellite));
  render(samples.offer!);
}

async function start(): Promise<void> {
  try {
    maplibregl.setWorkerUrl(new URL(workerUrl, document.baseURI).href);
    const protocol = new Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);

    const mapUrl = new URL(MAP_FILE, document.baseURI).href;
    const roadsUrl = new URL(ROADS_FILE, document.baseURI).href;
    const placesUrl = new URL(PLACES_FILE, document.baseURI).href;

    const [archiveBuf, roadsData, placesData] = await Promise.all([
      loadWholeFile(mapUrl),
      fetch(roadsUrl)
        .then(r => (r.ok ? (r.json() as Promise<RoadGraph>) : null))
        .catch(() => null),
      fetch(placesUrl)
        .then(r => (r.ok ? (r.json() as Promise<PlacesFile>) : null))
        .catch(() => null),
    ]);

    if (roadsData && roadsData.v === 1 && Array.isArray(roadsData.nodes) && Array.isArray(roadsData.edges)) {
      roadIndex = new RoadIndex(roadsData);
    }
    if (placesData && placesData.v === 1 && Array.isArray(placesData.places)) {
      basePlaces = placesData.places;
      mergedPlaces = mergePlaces(basePlaces, liveLandmarks);
    }

    const archive = new PMTiles(new BufferSource(mapUrl, archiveBuf));
    await archive.getHeader();
    protocol.add(archive);

    map = new maplibregl.Map({
      container: 'map',
      style: buildStyle(mapUrl),
      center: [TOWN_CENTER.lng, TOWN_CENTER.lat],
      zoom: 14.5,
      minZoom: 11,
      maxZoom: 18.5,
      maxBounds: [
        [MAP_BOUNDS[0], MAP_BOUNDS[1]],
        [MAP_BOUNDS[2], MAP_BOUNDS[3]],
      ],
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    map.touchZoomRotate.disableRotation();

    const pauseFollow = (ev: { originalEvent?: unknown }) => {
      if (ev.originalEvent && following) {
        following = false;
        camera = 'free';
        bridge?.followChanged(false);
      }
    };
    map.on('movestart', pauseFollow);
    map.on('dragstart', pauseFollow);
    map.on('zoomstart', pauseFollow);
    const release = () => {
      touching = false;
      startGlide();
    };
    const surface = map.getCanvasContainer();
    surface.addEventListener('touchstart', () => { touching = true; }, { passive: true });
    surface.addEventListener('mousedown', () => { touching = true; });
    window.addEventListener('touchend', ev => { if (ev.touches.length === 0) release(); });
    window.addEventListener('touchcancel', release);
    window.addEventListener('mouseup', release);
    // Between the map and its markers: the courier, the pins and the minutes always stay on top of the places.
    map.getCanvas().after(labelsEl);

    map.on('move', movePlaceLabels);
    map.on('moveend', schedulePlaceLabels);
    map.on('moveend', reportPick);
    map.on('movestart', () => pickEl.classList.add('up'));
    map.on('moveend', () => pickEl.classList.remove('up'));
    map.on('resize', schedulePlaceLabels);

    map.on('error', e => {
      console.warn('[courier-route] map error', e.error);
    });

    map.on('load', () => {
      const m = map!;
      mapLoaded = true;
      registerChevronImage(m);

      m.addSource('route-preview', { type: 'geojson', data: emptyFc() });
      m.addSource('route-lastmile', { type: 'geojson', data: emptyFc() });
      m.addSource('route-main', { type: 'geojson', data: emptyFc() });

      m.addLayer({
        id: 'route-preview-line',
        type: 'line',
        source: 'route-preview',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#087F5B', 'line-width': 3.5, 'line-opacity': 0.45, 'line-dasharray': [2, 2] },
      });
      m.addLayer({
        id: 'route-shadow-line',
        type: 'line',
        source: 'route-main',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#0F172A', 'line-width': 12, 'line-opacity': 0.16, 'line-blur': 2 },
      });
      m.addLayer({
        id: 'route-casing-line',
        type: 'line',
        source: 'route-main',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#FFFFFF', 'line-width': 9.5, 'line-opacity': 0.98 },
      });
      m.addLayer({
        id: 'route-main-line',
        type: 'line',
        source: 'route-main',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#087F5B', 'line-width': 5.8, 'line-opacity': 1 },
      });
      if (m.hasImage('route-chevron')) {
        m.addLayer({
          id: 'route-chevrons',
          type: 'symbol',
          source: 'route-main',
          layout: {
            'symbol-placement': 'line',
            'symbol-spacing': 56,
            'icon-image': 'route-chevron',
            'icon-size': 0.72,
            'icon-rotation-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
        });
      }
      m.addLayer({
        id: 'route-lastmile-line',
        type: 'line',
        source: 'route-lastmile',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#087F5B', 'line-width': 3.6, 'line-opacity': 0.9, 'line-dasharray': [0.2, 2.2] },
      });

      applySatellite(satellite);
      schedulePlaceLabels();

      if (latestInput) render(latestInput);
      if (bridge) bridge.ready();
      else if (new URLSearchParams(window.location.search).get('demo') === '1') setupDemo();
    });
  } catch (err) {
    console.warn('[courier-route] map unavailable', err);
    bridge?.failed(err instanceof Error ? err.message : 'map_init_failed');
  }
}

void start();
