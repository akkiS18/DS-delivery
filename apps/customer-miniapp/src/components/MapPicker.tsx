import { ArrowLeft, Layers, LocateFixed, Map as MapIcon, Search, X } from 'lucide-react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { t } from '../i18n';
import { findByAddress } from '../lib/addressSearch';
import { api } from '../lib/api';
import { filterLandmarks, landmarkMeta } from '../lib/landmarkKinds';
import { addressHint, autoAddress, roundedMeters, type Landmark } from '../lib/landmarks';
import { locateBest, ROUGH_METERS } from '../lib/locate';
import { insideBounds, MAP_BOUNDS, roundPoint, TOWN_CENTER, type LatLng } from '../lib/mapConfig';
import { computeLabelLayout, type LabelLayout } from '../lib/mapLabels';
import { buildVectorStyle, isDarkTheme, loadPaxtachiArchive } from '../lib/pmtilesMap';
import { haptic, pushBackHandler } from '../lib/telegram';
import { hasErrors, validateAddress } from '../lib/validation';
import { FlowButton } from './Flow';
import { KeepSwitch, type LocationPickerProps } from './LocationPicker';
import { Icon } from './ui';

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
 * Full-screen map picker (design approved 2026-12-22): the map fills the screen, the pin stands over its visible middle, the search is at the top
 * (it opens as a page of its own), and the sheet asks one thing: which house. Zoom is by pinch or double tap; satellite and GPS float on the map.
 *
 * Only a spot the customer pointed at is saved (owner 2026-12-27; the middle of the town used to be taken when nothing was): the map moved under the
 * pin, a place chosen, or GPS. A written address is looked up among the landmarks and shown for the customer to confirm; when it names none, the GPS button is asked for.
 */
export default function MapPicker({ value, addressText, saving, onSave, onCancel, onState, keep, onKeep }: LocationPickerProps) {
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
  const pickedRef = useRef(pickedCoords); pickedRef.current = pickedCoords;
  const [guess, setGuess] = useState<Landmark | null>(null); // the pick is only what the written address seemed to name
  const [askLocate, setAskLocate] = useState(false); // nothing was found: the GPS button is pointed out
  const [touched, setTouched] = useState(false);
  const [typing, setTyping] = useState(false); // the address field has the keyboard: the sheet keeps only the field and the button
  const inputRef = useRef<HTMLInputElement>(null);
  const [note, setNoteText] = useState('');
  const setNote = useCallback((s: string) => { setNoteText(s); setAskLocate(false); }, []);
  const [locating, setLocating] = useState(false);
  const locatingRef = useRef(locating); locatingRef.current = locating;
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

  /** Where the map is being taken; null once it is there or the customer moved it. A change of the sheet's height would otherwise stop it half-way. */
  const goalRef = useRef<{ at: LatLng; zoom: number } | null>(null);
  const goTo = useCallback((at: LatLng, zoom: number, duration: number) => {
    goalRef.current = { at, zoom };
    mapRef.current?.easeTo({ center: [at.lng, at.lat], zoom, duration });
  }, []);

  const applySuggestion = useCallback((p: LatLng, hintOverride?: string) => {
    const rounded = roundPoint(p);
    setPickedCoords(rounded);
    setGuess(null);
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
    goTo({ lat: l.lat, lng: l.lng }, Math.max(mapRef.current?.getZoom() ?? 0, 16.8), 400);
    setCenter({ lat: l.lat, lng: l.lng });
    applySuggestionRef.current(l, l.name);
    setNote('');
    setSearchOpen(false);
    setRippleKey(k => k + 1);
  }, []);
  const chooseRef = useRef(chooseLandmark); chooseRef.current = chooseLandmark;

  /**
   * Looks for the place the written address names. A new find moves the pin there and waits for the customer's word (his text is not touched);
   * nothing found takes an earlier guess back. Returns the place.
   */
  const lookUp = (): Landmark | null => {
    const place = findByAddress(landmarks, text);
    if (!place) {
      if (guess) { setGuess(null); setPickedCoords(null); setNote(''); }
      return null;
    }
    if (place.id === guess?.id) return place;
    endLocate.current();
    goTo({ lat: place.lat, lng: place.lng }, Math.max(mapRef.current?.getZoom() ?? 0, 16.8), 500);
    setCenter({ lat: place.lat, lng: place.lng });
    setPickedCoords(roundPoint(place));
    setGuess(place);
    setNote(t('Taxminan shu yer: {name}. Belgini uyingiz ustiga suring yoki shu joyni saqlang.', { name: place.name }));
    setRippleKey(k => k + 1);
    return place;
  };
  /** Still free to look: the customer has not pointed at a spot himself, and GPS is not on its way. */
  const mayLookUp = () => (pickedCoords === null || guess !== null) && !locatingRef.current;
  const askForLocate = () => {
    setNote(t('Bu joyni topa olmadik. „Joylashuvim“ tugmasini bosing yoki xaritani surib, belgini uyingiz ustiga qo‘ying.'));
    setAskLocate(true);
  };

  // The picker was opened with a written address and no spot (or it was written before the landmarks came).
  useEffect(() => {
    if (landmarks.length > 0 && mayLookUp() && !typing && !hasErrors(validateAddress({ addressText: text, lat: null, lng: null }))) lookUp();
  }, [landmarks]);

  useEffect(() => {
    let cancelled = false;
    let ready = false;
    let dragged = false;
    let map: maplibregl.Map | null = null;
    report.current?.('loading');
    const timer = window.setTimeout(() => { if (!ready && !cancelled) report.current?.('failed'); }, LOAD_TIMEOUT_MS);

    void (async () => {
      try {
        const url = await loadPaxtachiArchive();
        styleUrlRef.current = url;
        if (cancelled || !box.current) return;
        const start = pickedRef.current ?? TOWN_CENTER; // a place may have been found while the map was loading
        map = new maplibregl.Map({
          container: box.current,
          style: buildVectorStyle(url, isDarkTheme(), true),
          center: [start.lng, start.lat],
          zoom: pickedRef.current ? 17 : 15.5,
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
            goalRef.current = null;
            setDragging(true);
            setSearchOpen(false);
          }
        });
        map.on('dragstart', () => { dragged = true; });
        map.on('move', scheduleLabels);
        map.on('zoom', scheduleLabels);
        map.on('resize', scheduleLabels);
        map.on('moveend', e => {
          if (!map) return;
          setDragging(false);
          const c = map.getCenter();
          setCenter({ lat: c.lat, lng: c.lng });
          scheduleLabels();
          const goal = goalRef.current;
          if (goal && Math.abs(goal.at.lat - c.lat) < 1e-5 && Math.abs(goal.at.lng - c.lng) < 1e-5) goalRef.current = null;
          if (!(e as { originalEvent?: unknown }).originalEvent) return;
          const pointed = dragged || pickedRef.current !== null;
          dragged = false;
          if (!pointed) return; // zooming in to look around is not an answer yet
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
    const goal = goalRef.current;
    map.setPadding({ bottom: sheetHeight, top: 0, left: 0, right: 0 });
    if (goal) goTo(goal.at, goal.zoom, 400);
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

  const locate = () => {
    haptic.tap();
    if (!navigator.geolocation) { setNote(t('Joylashuvni aniqlab bo‘lmadi')); return; }
    endLocate.current();
    setLocating(true);
    locatingRef.current = true; // leaving the field must not start a search now
    inputRef.current?.blur();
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
          goTo(here, 17, 500);
        }
        setCenter(here);
        applySuggestionRef.current(here);
        setNote(last && fix.accuracy > ROUGH_METERS ? t('Joylashuv taxminiy (±{n} m): xaritani surib, belgini uyingiz ustiga qo‘ying', { n: Number.isFinite(fix.accuracy) ? Math.round(fix.accuracy) : '?' }) : '');
        setRippleKey(k => k + 1);
      },
      onProblem: p => { setLocating(false); setNote(p === 'denied' ? t('Joylashuvga ruxsat yo‘q. Xaritani qo‘lda suring yoki joyni qidiring.') : t('Joylashuvni aniqlab bo‘lmadi')); },
    });
  };

  const handleSave = () => {
    setTouched(true);
    if (hasErrors(errors)) { haptic.error(); inputRef.current?.focus(); return; }
    if (mayLookUp()) {
      inputRef.current?.blur(); // the keyboard goes, so the map and the message are seen
      const place = lookUp();
      if (!place) askForLocate();
      if (!place || place.id !== guess?.id) { haptic.error(); return; } // nothing pointed at yet, or a find the customer has not seen: the next press saves it
    }
    if (!pickedCoords) { haptic.error(); inputRef.current?.blur(); return; } // GPS is still looking: the pin says so
    void onSave({ addressText: text.trim(), lat: pickedCoords.lat, lng: pickedCoords.lng });
  };
  const leaveField = () => {
    setTyping(false);
    if (mayLookUp() && !hasErrors(errors) && !lookUp()) askForLocate();
  };

  const pinTip = dragging
    ? t('Joyni belgilang…')
    : locating
      ? t('Aniq joylashuv olinmoqda…')
      : !pickedCoords
        ? t('Uyingizni belgilang')
        : guess ? t('Taxminan shu yer') : t('Shu yerga yetkazamiz');

  return (
    <div
      className="map-overlay map-flow"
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

        <div className="mapf-top">
          <button type="button" className="mapf-round" onClick={onCancel} aria-label={t('Yopish')}><Icon as={ArrowLeft} size={22} /></button>
          <button type="button" className="mapf-search" onClick={() => { haptic.tap(); setSearchOpen(true); }}><Icon as={Search} size={20} /><span>{t('Joy yoki mo‘ljal qidirish')}</span></button>
        </div>

        <div className="mapf-side" onPointerDown={e => e.preventDefault()}>
          <button type="button" className={`mapf-round ${satellite ? 'on' : ''}`} onClick={toggleSatellite} aria-label={satellite ? t('Ko‘cha xaritasi') : t('Sun’iy yo‘ldosh')}><Icon as={Layers} size={21} /></button>
          <button type="button" className={`mapf-round ${locating ? 'busy' : ''} ${askLocate ? 'ask' : ''}`} onClick={locate} aria-label={t('Joylashuvim')}><Icon as={LocateFixed} size={21} />{askLocate && <b>{t('Joylashuvim')}</b>}</button>
        </div>
      </div>

      <div ref={sheetRef} className={`mapf-sheet ${typing ? 'typing' : ''}`}>
        {!typing && (
          <div className="mapf-ask">
            <h1>{t('Uyingiz qayerda?')}</h1>
            {note ? <p className={`note ${guess ? 'ok' : ''}`} role="status">{note}</p> : <p>{t('Xaritani surib, belgini uyingiz ustiga qo‘ying')}</p>}
          </div>
        )}
        <input ref={inputRef} id="map-addr-input" className={`mapf-field ${touched && errors.addressText ? 'bad' : ''}`} type="text" maxLength={500} value={text}
          onChange={e => setText(e.target.value)} onFocus={() => setTyping(true)} onBlur={leaveField}
          aria-label={t('Manzil (qo‘lda yozish)')} placeholder={t('Uy, kvartira yoki mo‘ljal')} />
        {touched && errors.addressText && <div className="ferr" role="alert">{errors.addressText}</div>}
        {!typing && <KeepSwitch {...(onKeep ? { keep: keep ?? true, onKeep } : {})} />}
        {/* The press must not first take the focus (and the keyboard) away: the button would jump from under the finger. */}
        <div onPointerDown={e => e.preventDefault()}>
          <FlowButton tone={hasErrors(errors) ? 'wait' : 'go'} busy={saving ?? false} label={hasErrors(errors) ? t('Uy yoki mo‘ljalni yozing') : t('Shu manzilni saqlash')} onClick={handleSave} />
        </div>
      </div>

      {searchOpen && (
        <div className="mapf-find">
          <div className="mapf-top">
            <button type="button" className="mapf-round" onClick={() => setSearchOpen(false)} aria-label={t('Ortga')}><Icon as={ArrowLeft} size={22} /></button>
            <label className="mapf-search on">
              <Icon as={Search} size={20} />
              <input type="search" autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Joy yoki mo‘ljal qidirish')} aria-label={t('Joy yoki mo‘ljal qidirish')} />
              {query && <button type="button" onClick={() => setQuery('')} aria-label={t('Tozalash')}><Icon as={X} size={18} /></button>}
            </label>
          </div>
          <div className="mapf-list" role="listbox" aria-label={t('Joy yoki mo‘ljal qidirish')}>
            {searchResults.length === 0 && <p className="mapf-none">{t('Mos joy topilmadi')}</p>}
            {searchResults.map(l => {
              const meta = landmarkMeta(l.kind);
              return (
                <button key={l.id} type="button" role="option" aria-selected={false} className="mapf-row" onClick={() => chooseLandmark(l)}>
                  <span className="mapf-ico" style={{ background: meta.color }}>
                    <svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={meta.svgPath} /></svg>
                  </span>
                  <span className="mapf-name"><b>{l.name}</b><small>{t(meta.labelKey)}</small></span>
                  <span className="mapf-dist">{t('{n} m', { n: roundedMeters(l.meters) })}</span>
                </button>
              );
            })}
            <button type="button" className="mapf-row pick" onClick={() => setSearchOpen(false)}><span className="mapf-ico plain"><Icon as={MapIcon} size={21} /></span><b>{t('Xaritadan qo‘lda belgilash')}</b></button>
          </div>
        </div>
      )}
    </div>
  );
}
