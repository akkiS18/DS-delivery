import {
  ArrowLeft, Check, Layers, MapPin, Maximize2, Minimize2, Minus, Navigation, Plus, Search, X,
} from 'lucide-react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// maplibre 6 starts its tile decoder from a separate file. Bundled, that file would not sit next to the library, so it is shipped as an asset
// of our own (same origin: allowed by the Content-Security-Policy, and packed into the APK).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { layers, namedFlavor } from '@protomaps/basemaps';
import { PMTiles, Protocol } from 'pmtiles';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import { api } from '../lib/api';
import { filterLandmarks, landmarkMeta } from '../lib/landmarkKinds';
import { addressHint, CHIP_COUNT, CHIP_RADIUS_METERS, NOTE_RADIUS_METERS, nearbyLandmarks, roundedMeters, type Landmark } from '../lib/landmarks';
import { insideBounds, MAP_BOUNDS, MAP_FILE, roundPoint, TOWN_CENTER, type LatLng, type MapState } from '../lib/mapConfig';
import { computeLabelLayout, type LabelLayout } from '../lib/mapLabels';
import { BufferSource, loadWholeFile } from '../lib/mapSource';
import { isAndroidApp } from '../lib/platform';
import { Icon } from './ui';

interface Props {
  /** The place the customer already chose (saved address, or an earlier pick); null = nothing chosen yet. */
  value: LatLng | null;
  /** [hint] = address text suggested from the nearest landmark (null when none is near). */
  onPick: (p: LatLng, hint: string | null) => void;
  onState: (s: MapState) => void;
}

const LOAD_TIMEOUT_MS = 15_000;
const SVG_NS = 'http://www.w3.org/2000/svg';
let protocol: Protocol | null = null;

function pmtilesProtocol(): Protocol {
  if (!protocol) {
    maplibregl.setWorkerUrl(new URL(workerUrl, document.baseURI).href);
    protocol = new Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);
  }
  return protocol;
}

const isDarkTheme = (): boolean =>
  typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';

/** Offline Protomaps vector street map + optional Esri satellite layer (hidden by default, loaded only when user taps Layers). */
function buildStyle(key: string, dark: boolean): maplibregl.StyleSpecification {
  const vectorLayers = layers('protomaps', namedFlavor(dark ? 'dark' : 'light'))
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

function createCategorySvg(pathD: string, size = 14): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', pathD);
  svg.appendChild(p);
  return svg;
}

/**
 * Yandex Maps-inspired DS Delivery address map: fixed lively DS emerald pin in the center, non-overlapping category icons + labels,
 * live landmark search, optional satellite layer, and a clean bottom summary card.
 */
export default function MapPicker({ value, onPick, onState }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleUrlRef = useRef<string>('');
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const onPickRef = useRef(onPick); onPickRef.current = onPick;
  const landmarksRef = useRef<Landmark[]>([]);
  /** Report a chosen spot together with the address text suggested by the nearest landmark. */
  const pick = useRef((p: LatLng, hint?: string) => onPickRef.current(p, hint ?? addressHint(landmarksRef.current, p)));
  const report = useRef(onState); report.current = onState;

  const [note, setNote] = useState('');
  const [chosen, setChosen] = useState(value !== null);
  const [landmarks, setLandmarks] = useState<Landmark[]>([]);
  const [center, setCenter] = useState<LatLng>(value ?? TOWN_CENTER);
  const [mapReady, setMapReady] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [rippleKey, setRippleKey] = useState(0);
  const [satellite, setSatellite] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [layout, setLayout] = useState<LabelLayout>({ mode: 'label', placed: [] });

  const satRef = useRef(satellite); satRef.current = satellite;
  landmarksRef.current = landmarks;
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    api.landmarks(ac.signal).then(r => setLandmarks(r.landmarks)).catch(() => { /* optional */ });
    return () => ac.abort();
  }, []);

  const landmarkMap = useMemo(() => {
    const m = new Map<string, Landmark>();
    for (const l of landmarks) m.set(l.id, l);
    return m;
  }, [landmarks]);

  const recomputeLabels = useCallback(() => {
    const map = mapRef.current;
    const el = box.current;
    if (!map || !el) return;
    const width = el.clientWidth;
    const height = el.clientHeight;
    if (!width || !height) return;
    const cx = width / 2;
    const cy = height / 2;
    const inputs = landmarksRef.current.map(l => {
      const pt = map.project([l.lng, l.lat]);
      return {
        id: l.id,
        x: pt.x,
        y: pt.y,
        text: l.name,
        priority: Math.hypot(pt.x - cx, pt.y - cy),
      };
    });
    setLayout(computeLabelLayout(inputs, map.getZoom(), { width, height }));
  }, []);

  const scheduleLabels = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      recomputeLabels();
    });
  }, [recomputeLabels]);

  const chooseLandmark = useCallback((l: Landmark) => {
    const map = mapRef.current;
    map?.easeTo({ center: [l.lng, l.lat], zoom: Math.max(map.getZoom(), 16.8), duration: 400 });
    pick.current(roundPoint(l), l.name);
    setChosen(true);
    setNote('');
    setSearchOpen(false);
    setRippleKey(k => k + 1);
  }, []);
  const chooseRef = useRef(chooseLandmark); chooseRef.current = chooseLandmark;

  useEffect(() => {
    let cancelled = false;
    let ready = false;
    let map: maplibregl.Map | null = null;
    report.current('loading');
    const timer = window.setTimeout(() => { if (!ready && !cancelled) report.current('failed'); }, LOAD_TIMEOUT_MS);

    void (async () => {
      try {
        const url = new URL(MAP_FILE, document.baseURI).href;
        styleUrlRef.current = url;
        const archive = isAndroidApp ? new PMTiles(new BufferSource(url, await loadWholeFile(url))) : new PMTiles(url);
        await archive.getHeader();
        if (cancelled || !box.current) return;
        pmtilesProtocol().add(archive);
        const start = value ?? TOWN_CENTER;
        map = new maplibregl.Map({
          container: box.current,
          style: buildStyle(url, isDarkTheme()),
          center: [start.lng, start.lat],
          zoom: value ? 17 : 15.5,
          minZoom: 11,
          maxZoom: 19,
          maxBounds: [[MAP_BOUNDS[0], MAP_BOUNDS[1]], [MAP_BOUNDS[2], MAP_BOUNDS[3]]],
          attributionControl: { compact: true },
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
        });
        map.touchZoomRotate.disableRotation();
        mapRef.current = map;

        map.on('load', () => {
          ready = true;
          window.clearTimeout(timer);
          setMapReady(true);
          report.current('ready');
          scheduleLabels();
        });
        map.on('styledata', () => {
          if (map?.getLayer('esri-sat')) {
            map.setLayoutProperty('esri-sat', 'visibility', satRef.current ? 'visible' : 'none');
          }
        });
        map.on('error', e => console.warn('[map] error', e.error));
        map.on('movestart', e => {
          if ((e as { originalEvent?: unknown }).originalEvent) {
            setDragging(true);
            setSearchOpen(false);
          }
        });
        map.on('move', scheduleLabels);
        map.on('zoom', scheduleLabels);
        map.on('resize', scheduleLabels);
        map.on('moveend', e => {
          if (!map) return;
          setDragging(false);
          const c = map.getCenter();
          setCenter({ lat: c.lat, lng: c.lng });
          scheduleLabels();
          if (!(e as { originalEvent?: unknown }).originalEvent) return;
          pick.current(roundPoint({ lat: c.lat, lng: c.lng }));
          setChosen(true);
          setNote('');
          setRippleKey(k => k + 1);
        });
      } catch (err) {
        console.warn('[map] unavailable, using the text address', err);
        if (!cancelled) report.current('failed');
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  // Re-sync MapLibre vector flavor when app theme flips between light and dark.
  useEffect(() => {
    if (!mapReady || typeof MutationObserver === 'undefined') return;
    let lastDark = isDarkTheme();
    const obs = new MutationObserver(() => {
      const nextDark = isDarkTheme();
      if (nextDark === lastDark || !mapRef.current || !styleUrlRef.current) return;
      lastDark = nextDark;
      mapRef.current.setStyle(buildStyle(styleUrlRef.current, nextDark));
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, [mapReady]);

  // Icon-only markers (labels are rendered in our non-overlapping overlay above).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const markers = landmarks.map(l => {
      const meta = landmarkMeta(l.kind);
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'lm-ico';
      el.style.background = meta.color;
      el.setAttribute('aria-label', l.name);
      el.appendChild(createCategorySvg(meta.svgPath, 14));
      el.addEventListener('click', ev => {
        ev.stopPropagation();
        chooseRef.current(l);
      });
      return new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([l.lng, l.lat]).addTo(map);
    });
    scheduleLabels();
    return () => markers.forEach(m => m.remove());
  }, [landmarks, mapReady, scheduleLabels]);

  // Resize MapLibre when expanding/collapsing fullscreen.
  useEffect(() => {
    if (!mapReady) return;
    const id = window.requestAnimationFrame(() => {
      mapRef.current?.resize();
      scheduleLabels();
    });
    return () => window.cancelAnimationFrame(id);
  }, [fullscreen, mapReady, scheduleLabels]);

  const chips = useMemo(() => nearbyLandmarks(landmarks, center, CHIP_RADIUS_METERS, CHIP_COUNT), [landmarks, center]);
  const nearest = chosen ? nearbyLandmarks(landmarks, center, NOTE_RADIUS_METERS, 1)[0] : undefined;
  const searchResults = useMemo(() => (searchOpen ? filterLandmarks(landmarks, query, center, 6) : []), [searchOpen, landmarks, query, center]);

  const toggleSatellite = () => {
    const next = !satellite;
    setSatellite(next);
    const map = mapRef.current;
    if (map?.getLayer('esri-sat')) {
      map.setLayoutProperty('esri-sat', 'visibility', next ? 'visible' : 'none');
    }
  };

  const zoomBy = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ zoom: Math.max(11, Math.min(19, map.getZoom() + delta)), duration: 220 });
  };

  const locate = () => {
    if (!navigator.geolocation) { setNote(t('Joylashuvni aniqlab bo‘lmadi')); return; }
    navigator.geolocation.getCurrentPosition(
      p => {
        const here = roundPoint({ lat: p.coords.latitude, lng: p.coords.longitude });
        if (!insideBounds(here)) { setNote(t('Siz xarita hududidan tashqaridasiz — pinni qo‘lda qo‘ying')); return; }
        const map = mapRef.current;
        if (map) {
          if (!userMarkerRef.current) {
            const dot = document.createElement('div');
            dot.className = 'map-user-dot';
            const pulse = document.createElement('span');
            const core = document.createElement('i');
            dot.append(pulse, core);
            userMarkerRef.current = new maplibregl.Marker({ element: dot, anchor: 'center' }).setLngLat([here.lng, here.lat]).addTo(map);
          } else {
            userMarkerRef.current.setLngLat([here.lng, here.lat]);
          }
          map.easeTo({ center: [here.lng, here.lat], zoom: 17, duration: 500 });
        }
        pick.current(here);
        setChosen(true);
        setNote('');
        setRippleKey(k => k + 1);
      },
      () => setNote(t('Joylashuvga ruxsat berilmadi')),
      { timeout: 8000, maximumAge: 60_000 },
    );
  };

  return (
    <div className={`map-wrap ${fullscreen ? 'full' : ''}`}>
      <div className={`map-box ${dragging ? 'dragging' : ''}`} data-lm={layout.mode}>
        <div ref={box} className="map-canvas" role="application" aria-label={t('Xarita')} />

        {/* Non-overlapping landmark label pills + subtle leader lines */}
        {layout.mode === 'label' && layout.placed.length > 0 && (
          <div className="lm-overlay" aria-hidden>
            <svg className="lm-leaders">
              {layout.placed.map(p => (
                p.nudged ? (
                  <line key={p.id} x1={p.x} y1={p.y} x2={p.anchorX} y2={p.anchorY} />
                ) : null
              ))}
            </svg>
            {layout.placed.map(p => {
              const lm = landmarkMap.get(p.id);
              if (!lm) return null;
              return (
                <button
                  key={p.id}
                  type="button"
                  className="lm-pill"
                  style={{ left: p.left, top: p.top, maxWidth: p.width }}
                  onClick={() => chooseLandmark(lm)}
                >
                  {lm.name}
                </button>
              );
            })}
          </div>
        )}

        {/* Top floating search bar */}
        <div className="map-top">
          {fullscreen && (
            <button type="button" className="map-fab" onClick={() => setFullscreen(false)} aria-label={t('Yopish')}>
              <Icon as={ArrowLeft} size={20} />
            </button>
          )}
          <div className="map-search">
            <Icon as={Search} size={17} className="map-search-ico" />
            <input
              type="search"
              value={query}
              onFocus={() => setSearchOpen(true)}
              onChange={e => { setQuery(e.target.value); setSearchOpen(true); }}
              placeholder={t('Joy yoki mo‘ljal qidirish...')}
              aria-label={t('Joy yoki mo‘ljal qidirish...')}
            />
            {(query || searchOpen) && (
              <button
                type="button"
                className="map-search-clr"
                onClick={() => { setQuery(''); setSearchOpen(false); }}
                aria-label={t('Tozalash')}
              >
                <Icon as={X} size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Floating search results */}
        {searchOpen && (
          <div className="map-search-list" role="listbox">
            {searchResults.length === 0 ? (
              <div className="map-search-empty">{t('Mos joy topilmadi')}</div>
            ) : (
              searchResults.map(l => {
                const meta = landmarkMeta(l.kind);
                return (
                  <button key={l.id} type="button" className="map-search-row" onClick={() => chooseLandmark(l)}>
                    <span className="map-search-badge" style={{ background: meta.color }}>
                      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <path d={meta.svgPath} />
                      </svg>
                    </span>
                    <span className="map-search-txt">
                      <b>{l.name}</b>
                      <small>{t(meta.labelKey)}</small>
                    </span>
                    <span className="map-search-dist">{t('{n} m', { n: roundedMeters(l.meters) })}</span>
                  </button>
                );
              })
            )}
          </div>
        )}

        {/* Right-side floating controls */}
        <div className="map-controls">
          <button
            type="button"
            className="map-fab"
            onClick={() => setFullscreen(f => !f)}
            aria-label={fullscreen ? t('Yopish') : t('Katta xarita')}
          >
            <Icon as={fullscreen ? Minimize2 : Maximize2} size={19} />
          </button>
          <div className="map-zoom">
            <button type="button" onClick={() => zoomBy(0.8)} aria-label={t('Yaqinlashtirish')}>
              <Icon as={Plus} size={18} />
            </button>
            <i aria-hidden />
            <button type="button" onClick={() => zoomBy(-0.8)} aria-label={t('Uzoqlashtirish')}>
              <Icon as={Minus} size={18} />
            </button>
          </div>
          <button
            type="button"
            className={`map-fab ${satellite ? 'on' : ''}`}
            onClick={toggleSatellite}
            aria-label={satellite ? t('Ko‘cha xaritasi') : t('Sun’iy yo‘ldosh')}
          >
            <Icon as={Layers} size={19} />
          </button>
        </div>

        {/* Bottom-right GPS locate */}
        <button type="button" className="map-locate" onClick={locate} aria-label={t('Joylashuvim')}>
          <Icon as={Navigation} size={20} />
        </button>

        {/* Lively center DS pin */}
        <div className="map-pin-ground" aria-hidden>
          <div className="map-pin-shadow" />
          <div className="map-pin-target" />
          {rippleKey > 0 && <div key={rippleKey} className="map-pin-ripple" />}
        </div>
        <div className="map-pin-wrap" aria-hidden>
          <div className="map-pin-tip">{dragging ? t('Joyni belgilang…') : t('Shu yerga yetkazamiz')}</div>
          <div className="map-pin-body">
            <div className="map-pin-head">
              <div className="map-pin-core">
                <div className="map-pin-dot" />
              </div>
            </div>
            <div className="map-pin-stem" />
          </div>
        </div>
      </div>

      {/* DS detected address card & quick nearby landmark chips */}
      <div className="map-sheet">
        <div className="map-near-card" role="status">
          <div className="map-near-ico" aria-hidden>
            <Icon as={MapPin} size={20} />
          </div>
          <div className="map-near-body">
            {note ? (
              <div className="small err">{note}</div>
            ) : nearest ? (
              <>
                <div className="map-near-title">{t('{name} yaqinida', { name: nearest.name })}</div>
                <div className="map-near-sub">
                  {t('~{m} m · {kind}', { m: roundedMeters(nearest.meters), kind: t(landmarkMeta(nearest.kind).labelKey) })}
                </div>
              </>
            ) : chosen ? (
              <div className="map-near-title">{t('Joy belgilandi')}</div>
            ) : (
              <div className="map-near-sub">{t('Xaritani suring: belgi uyingiz ustida tursin')}</div>
            )}
          </div>
        </div>

        {chips.length > 0 && (
          <div className="stack" style={{ gap: 6 }}>
            <div className="small sub">{t('Yaqin joylar')}</div>
            <div className="chips">
              {chips.map(l => (
                <button key={l.id} type="button" className="chip map-chip" onClick={() => chooseLandmark(l)}>
                  <span className="map-chip-dot" style={{ background: landmarkMeta(l.kind).color }} aria-hidden />
                  <span>{l.name} · {t('{n} m', { n: roundedMeters(l.meters) })}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {fullscreen && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              pick.current(roundPoint(center));
              setChosen(true);
              setFullscreen(false);
            }}
          >
            <Icon as={Check} size={20} />
            {t('Shu manzilni tasdiqlash')}
          </button>
        )}
      </div>
    </div>
  );
}
