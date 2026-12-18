import {
  ArrowLeft, Layers, MapPin, Minus, Navigation, Pencil, Plus, Search, X,
} from 'lucide-react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { t } from '../i18n';
import { api } from '../lib/api';
import { filterLandmarks, landmarkMeta } from '../lib/landmarkKinds';
import { addressHint, autoAddress, roundedMeters, type Landmark } from '../lib/landmarks';
import { locateBest, ROUGH_METERS } from '../lib/locate';
import { insideBounds, MAP_BOUNDS, roundPoint, TOWN_CENTER, type LatLng } from '../lib/mapConfig';
import { computeLabelLayout, type LabelLayout } from '../lib/mapLabels';
import { buildVectorStyle, isDarkTheme, loadPaxtachiArchive } from '../lib/pmtilesMap';
import { haptic, pushBackHandler } from '../lib/telegram';
import { hasErrors, validateAddress } from '../lib/validation';
import type { LocationPickerProps } from './LocationPicker';
import { Button, Icon } from './ui';

const LOAD_TIMEOUT_MS = 15_000;
const DEFAULT_SHEET_HEIGHT = 248;
const SVG_NS = 'http://www.w3.org/2000/svg';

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
 * Full-screen Yandex-style DS Delivery map picker: 100% viewport map, lively emerald center pin above the bottom sheet,
 * floating map-only controls (back, zoom, satellite, GPS), and an uncluttered bottom sheet (search, manual address, cancel/save).
 */
export default function MapPicker({ value, addressText, saving, onSave, onCancel, onState }: LocationPickerProps) {
  const box = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleUrlRef = useRef<string>('');
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const landmarksRef = useRef<Landmark[]>([]);
  const autoTextRef = useRef<string | null>(null);
  const report = useRef(onState); report.current = onState;
  const onCancelRef = useRef(onCancel); onCancelRef.current = onCancel;

  const [text, setText] = useState(addressText);
  const [pickedCoords, setPickedCoords] = useState<LatLng | null>(value);
  const [touched, setTouched] = useState(false);
  const [note, setNote] = useState('');
  const [locating, setLocating] = useState(false);
  const stopLocate = useRef<(() => void) | null>(null);
  /** The customer took over (moved the map, chose a place) or left: a later GPS answer must not move the pin again. */
  const endLocate = useRef(() => { stopLocate.current?.(); stopLocate.current = null; setLocating(false); });
  const [landmarks, setLandmarks] = useState<Landmark[]>([]);
  const [center, setCenter] = useState<LatLng>(value ?? TOWN_CENTER);
  const [mapReady, setMapReady] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [rippleKey, setRippleKey] = useState(0);
  const [satellite, setSatellite] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchOpenRef = useRef(false);
  searchOpenRef.current = searchOpen;
  const [sheetHeight, setSheetHeight] = useState(DEFAULT_SHEET_HEIGHT);
  const [layout, setLayout] = useState<LabelLayout>({ mode: 'label', placed: [] });

  const satRef = useRef(satellite); satRef.current = satellite;
  landmarksRef.current = landmarks;
  const rafRef = useRef<number | null>(null);

  const applySuggestion = useCallback((p: LatLng, hintOverride?: string) => {
    const rounded = roundPoint(p);
    setPickedCoords(rounded);
    const hint = hintOverride ?? addressHint(landmarksRef.current, rounded);
    setText(cur => {
      const next = autoAddress(cur, autoTextRef.current, hint);
      if (next !== null) {
        autoTextRef.current = next || null;
        return next;
      }
      return cur;
    });
  }, []);
  const applySuggestionRef = useRef(applySuggestion); applySuggestionRef.current = applySuggestion;

  // Lock background page scroll and register Android / Telegram back + Escape handlers while full-screen map is open.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleBack = () => {
      if (searchOpenRef.current) setSearchOpen(false);
      else onCancelRef.current();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') handleBack(); };
    window.addEventListener('keydown', onKey);
    const offBack = pushBackHandler(handleBack);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      offBack();
    };
  }, []);

  // Measure the collapsed bottom sheet height so the pin and MapLibre camera center sit in the visible map area above it.
  useEffect(() => {
    const el = sheetRef.current;
    if (!el || searchOpen || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h > 120) setSheetHeight(h);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [searchOpen]);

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
    const cy = Math.max(80, (height - sheetHeight) / 2);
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
  }, [sheetHeight]);

  const scheduleLabels = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      recomputeLabels();
    });
  }, [recomputeLabels]);

  const chooseLandmark = useCallback((l: Landmark) => {
    haptic.tap();
    endLocate.current();
    const map = mapRef.current;
    map?.easeTo({ center: [l.lng, l.lat], zoom: Math.max(map.getZoom(), 16.8), duration: 400 });
    setCenter({ lat: l.lat, lng: l.lng });
    applySuggestionRef.current(l, l.name);
    setNote('');
    setSearchOpen(false);
    setRippleKey(k => k + 1);
  }, []);
  const chooseRef = useRef(chooseLandmark); chooseRef.current = chooseLandmark;

  useEffect(() => {
    let cancelled = false;
    let ready = false;
    let map: maplibregl.Map | null = null;
    report.current?.('loading');
    const timer = window.setTimeout(() => { if (!ready && !cancelled) report.current?.('failed'); }, LOAD_TIMEOUT_MS);

    void (async () => {
      try {
        const url = await loadPaxtachiArchive();
        styleUrlRef.current = url;
        if (cancelled || !box.current) return;
        const start = value ?? TOWN_CENTER;
        map = new maplibregl.Map({
          container: box.current,
          style: buildVectorStyle(url, isDarkTheme(), true),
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
          report.current?.('ready');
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
            endLocate.current();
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
          applySuggestionRef.current({ lat: c.lat, lng: c.lng });
          setNote('');
          setRippleKey(k => k + 1);
        });
      } catch (err) {
        console.warn('[map] unavailable, falling back to text address', err);
        if (!cancelled) report.current?.('failed');
      }
    })();

    return () => {
      cancelled = true;
      stopLocate.current?.();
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

  // Keep MapLibre center aligned with the visible area above the floating bottom sheet.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setPadding({ bottom: sheetHeight, top: 0, left: 0, right: 0 });
    scheduleLabels();
  }, [mapReady, sheetHeight, scheduleLabels]);

  // Re-sync MapLibre vector flavor when app theme flips between light and dark.
  useEffect(() => {
    if (!mapReady || typeof MutationObserver === 'undefined') return;
    let lastDark = isDarkTheme();
    const obs = new MutationObserver(() => {
      const nextDark = isDarkTheme();
      if (nextDark === lastDark || !mapRef.current || !styleUrlRef.current) return;
      lastDark = nextDark;
      mapRef.current.setStyle(buildVectorStyle(styleUrlRef.current, nextDark, true));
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

  const searchResults = useMemo(() => (searchOpen ? filterLandmarks(landmarks, query, center, 8) : []), [searchOpen, landmarks, query, center]);
  const errors = validateAddress({ addressText: text, lat: null, lng: null });

  const toggleSatellite = () => {
    haptic.tap();
    const next = !satellite;
    setSatellite(next);
    const map = mapRef.current;
    if (map?.getLayer('esri-sat')) {
      map.setLayoutProperty('esri-sat', 'visibility', next ? 'visible' : 'none');
    }
  };

  const zoomBy = (delta: number) => {
    haptic.tap();
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ zoom: Math.max(11, Math.min(19, map.getZoom() + delta)), duration: 220 });
  };

  const locate = () => {
    haptic.tap();
    if (!navigator.geolocation) { setNote(t('Joylashuvni aniqlab bo‘lmadi')); return; }
    endLocate.current();
    setLocating(true);
    setNote('');
    stopLocate.current = locateBest({
      onFix: (fix, last) => {
        if (last) setLocating(false);
        const here = roundPoint(fix);
        if (!insideBounds(here)) { endLocate.current(); setNote(t('Siz xarita hududidan tashqaridasiz — pinni qo‘lda qo‘ying')); return; }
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
        setCenter(here);
        applySuggestionRef.current(here);
        setNote(last && fix.accuracy > ROUGH_METERS ? t('Joylashuv taxminiy (±{n} m): xaritani surib, belgini uyingiz ustiga qo‘ying', { n: Number.isFinite(fix.accuracy) ? Math.round(fix.accuracy) : '?' }) : '');
        setRippleKey(k => k + 1);
      },
      onProblem: p => { setLocating(false); setNote(p === 'denied' ? t('Joylashuvga ruxsat berilmadi') : t('Joylashuvni aniqlab bo‘lmadi')); },
    });
  };

  const handleSave = () => {
    setTouched(true);
    if (hasErrors(errors)) { haptic.error(); return; }
    const finalPoint = pickedCoords ?? roundPoint(center);
    void onSave({ addressText: text.trim(), lat: finalPoint.lat, lng: finalPoint.lng });
  };

  const pinTip = dragging
    ? t('Joyni belgilang…')
    : locating
      ? t('Aniq joylashuv olinmoqda…')
      : t('Shu yerga yetkazamiz');

  return (
    <div
      className="map-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t('Xarita')}
      style={{ '--map-sheet-h': `${sheetHeight}px` } as CSSProperties}
    >
      <div className={`map-stage ${dragging ? 'dragging' : ''}`} data-lm={layout.mode}>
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

        {/* Lively center DS pin centered above the bottom sheet */}
        <div className="map-pin-ground" aria-hidden>
          <div className="map-pin-shadow" />
          <div className="map-pin-target" />
          {rippleKey > 0 && <div key={rippleKey} className="map-pin-ripple" />}
        </div>
        <div className="map-pin-wrap" aria-hidden>
          <div className="map-pin-tip">{pinTip}</div>
          <div className="map-pin-body">
            <div className="map-pin-head">
              <div className="map-pin-core">
                <div className="map-pin-dot" />
              </div>
            </div>
            <div className="map-pin-stem" />
          </div>
        </div>

        {/* Top-left back/close button directly on the map */}
        <button
          type="button"
          className="map-back-fab"
          onClick={() => (searchOpen ? setSearchOpen(false) : onCancel())}
          aria-label={t('Yopish')}
        >
          <Icon as={ArrowLeft} size={20} />
        </button>

        {/* Right-side floating controls directly on the map */}
        {!searchOpen && (
          <div className="map-right-stack">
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
            <button
              type="button"
              className={`map-locate ${locating ? 'busy' : ''}`}
              onClick={locate}
              aria-label={t('Joylashuvim')}
            >
              <Icon as={Navigation} size={20} />
            </button>
          </div>
        )}

        {/* GPS problem / rough accuracy floating note */}
        {!searchOpen && note && (
          <div className="map-note-pill" role="status">{note}</div>
        )}
      </div>

      {/* Dimmed scrim when search expands the bottom sheet */}
      {searchOpen && <div className="map-scrim" onClick={() => setSearchOpen(false)} aria-hidden />}

      {/* Yandex-style fixed floating bottom sheet */}
      <div ref={sheetRef} className={`map-bs ${searchOpen ? 'searching' : ''}`}>
        <span className="map-bs-grab" aria-hidden />

        <div className={`map-bs-search ${searchOpen ? 'focused' : ''}`}>
          <Icon as={Search} size={18} className="map-bs-search-ico" />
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
              className="map-bs-search-clr"
              onClick={() => { setQuery(''); setSearchOpen(false); }}
              aria-label={t('Tozalash')}
            >
              <Icon as={X} size={14} />
            </button>
          )}
        </div>

        {searchOpen && (
          <div className="map-bs-results" role="listbox">
            {searchResults.length === 0 ? (
              <div className="map-search-empty">{t('Mos joy topilmadi')}</div>
            ) : (
              searchResults.map(l => {
                const meta = landmarkMeta(l.kind);
                return (
                  <button key={l.id} type="button" className="map-search-row" onClick={() => chooseLandmark(l)}>
                    <span className="map-search-badge" style={{ background: meta.color }}>
                      <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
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
            <button type="button" className="map-bs-pickmap" onClick={() => setSearchOpen(false)}>
              <Icon as={MapPin} size={17} />
              <span>{t('Xaritadan qo‘lda belgilash')}</span>
            </button>
          </div>
        )}

        <div className="map-bs-addr">
          <label htmlFor="map-addr-input">{t('Manzil (qo‘lda yozish)')}</label>
          <div className={`map-bs-addr-box ${touched && errors.addressText ? 'invalid' : ''}`}>
            <Icon as={MapPin} size={18} className="map-bs-addr-ico" />
            <input
              id="map-addr-input"
              type="text"
              maxLength={500}
              value={text}
              onChange={e => setText(e.target.value)}
              placeholder={t('Ko‘cha, uy, kvartira, mo‘ljal')}
            />
            <Icon as={Pencil} size={15} className="map-bs-addr-edit" />
          </div>
          {touched && errors.addressText && <div className="err">{errors.addressText}</div>}
        </div>

        <div className="map-bs-actions">
          <Button variant="secondary" disabled={saving} onClick={onCancel}>{t('Bekor qilish')}</Button>
          <Button loading={saving} onClick={handleSave}>{t('Saqlash')}</Button>
        </div>
      </div>
    </div>
  );
}
