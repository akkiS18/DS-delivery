import { Maximize2, Minimize2, Phone } from 'lucide-react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { t, textOf } from '../i18n';
import { MAP_BOUNDS, TOWN_CENTER } from '../lib/mapConfig';
import { buildVectorStyle, isDarkTheme, loadPaxtachiArchive } from '../lib/pmtilesMap';
import { apiOrigin } from '../lib/platform';
import { initials, nameHue } from '../lib/rating';
import type { CourierLiveInfo, PlaceKind } from '../lib/types';
import { Icon } from './ui';

const SPEED_KMH: Record<string, number> = {
  CAR: 30,
  MOTO: 22,
  BIKE: 14,
  FOOT: 5,
};

function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

// Map pins are plain DOM (MapLibre markers), so the icons are inline SVG strings in the lucide style (no emoji: they differ per phone).
const svg = (body: string, size = 18): string =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICON_CAR = '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>';
const ICON_BIKE = '<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>';
const ICON_WALK = '<circle cx="12" cy="5" r="1"/><path d="m9 20 3-6 3 6"/><path d="m6 8 6 2 6-2"/><path d="M12 10v4"/>';
const ICON_FOOD = '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>';
const ICON_HOME = '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>';

function transportIcon(transport: string | null | undefined): string {
  switch (transport) {
    case 'CAR': return svg(ICON_CAR);
    case 'MOTO':
    case 'BIKE': return svg(ICON_BIKE);
    default: return svg(ICON_WALK);
  }
}

function transportLabel(transport: string | null | undefined): string | null {
  switch (transport) {
    case 'CAR': return t('Mashina');
    case 'MOTO': return t('Skuter / Moto');
    case 'BIKE': return t('Velosiped');
    case 'FOOT': return t('Piyoda kuryer');
    default: return null;
  }
}

function formatDistance(meters: number): string {
  if (meters < 1000) {
    const rounded = Math.max(50, Math.round(meters / 50) * 50);
    return t('{m} m', { m: rounded });
  }
  const km = (meters / 1000).toFixed(1);
  return t('{km} km', { km });
}

function actionStatus(courier: CourierLiveInfo, kind: PlaceKind | undefined): string {
  const t = textOf(kind);
  if (courier.arrivedAt) return t('Kuryer manzilingizga yetib keldi');
  if (courier.status === 'PICKED_UP') return t('Taomni oldi, sizga kelyapti');
  if (courier.status === 'ASSIGNED') return t('Restoranga ketyapti');
  return t('Kuryer biriktirildi');
}

function etaSummary(courier: CourierLiveInfo): string | null {
  if (courier.arrivedAt || !courier.live || !courier.mapPoints) return null;
  const target = courier.status === 'PICKED_UP' ? courier.mapPoints.customer : courier.mapPoints.restaurant;
  if (!target) return null;
  const meters = haversineMeters(courier.live, target);
  const kmh = SPEED_KMH[courier.transport ?? 'MOTO'] ?? 20;
  const min = Math.max(1, Math.round((meters / 1000 / kmh) * 60));
  return t('~{min} daq • {dist}', { min, dist: formatDistance(meters) });
}

function makeMarkerEl(kind: 'restaurant' | 'customer' | 'courier', icon = svg(ICON_BIKE)): HTMLDivElement {
  const el = document.createElement('div');
  if (kind === 'courier') {
    el.className = 'courier-map-pin courier';
    el.innerHTML = `<span class="courier-pin-pulse"></span><span class="courier-pin-core">${icon}</span>`;
  } else if (kind === 'restaurant') {
    el.className = 'courier-map-pin rest';
    el.innerHTML = svg(ICON_FOOD, 16);
  } else {
    el.className = 'courier-map-pin cust';
    el.innerHTML = svg(ICON_HOME, 16);
  }
  return el;
}

function CourierLiveMap({ courier }: { courier: CourierLiveInfo }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const courierMarkerRef = useRef<maplibregl.Marker | null>(null);
  const restMarkerRef = useRef<maplibregl.Marker | null>(null);
  const custMarkerRef = useRef<maplibregl.Marker | null>(null);
  const animRef = useRef<{ from: [number, number]; to: [number, number]; current: [number, number]; startMs: number; raf: number | null }>({
    from: [TOWN_CENTER.lng, TOWN_CENTER.lat],
    to: [TOWN_CENTER.lng, TOWN_CENTER.lat],
    current: [TOWN_CENTER.lng, TOWN_CENTER.lat],
    startMs: 0,
    raf: null,
  });
  const fittedRef = useRef(false);
  const [expanded, setExpanded] = useState(false);
  const [failed, setFailed] = useState(false);

  const restPt = courier.mapPoints?.restaurant ?? null;
  const custPt = courier.mapPoints?.customer ?? null;
  const livePt = courier.live ?? null;
  const icon = transportIcon(courier.transport);

  useEffect(() => {
    let cancelled = false;
    let map: maplibregl.Map | null = null;
    void (async () => {
      try {
        const url = await loadPaxtachiArchive();
        if (cancelled || !boxRef.current) return;
        const initCenter = livePt ?? restPt ?? custPt ?? TOWN_CENTER;
        map = new maplibregl.Map({
          container: boxRef.current,
          style: buildVectorStyle(url, isDarkTheme(), false),
          center: [initCenter.lng, initCenter.lat],
          zoom: 15,
          minZoom: 11,
          maxZoom: 18.5,
          maxBounds: [[MAP_BOUNDS[0], MAP_BOUNDS[1]], [MAP_BOUNDS[2], MAP_BOUNDS[3]]],
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
        });
        map.touchZoomRotate.disableRotation();
        mapRef.current = map;
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      if (animRef.current.raf !== null) {
        window.cancelAnimationFrame(animRef.current.raf);
        animRef.current.raf = null;
      }
      courierMarkerRef.current?.remove();
      restMarkerRef.current?.remove();
      custMarkerRef.current?.remove();
      courierMarkerRef.current = null;
      restMarkerRef.current = null;
      custMarkerRef.current = null;
      map?.remove();
      mapRef.current = null;
      fittedRef.current = false;
    };
  }, []);

  useEffect(() => {
    mapRef.current?.resize();
  }, [expanded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (restPt) {
      if (!restMarkerRef.current) {
        restMarkerRef.current = new maplibregl.Marker({ element: makeMarkerEl('restaurant'), anchor: 'center' })
          .setLngLat([restPt.lng, restPt.lat])
          .addTo(map);
      } else {
        restMarkerRef.current.setLngLat([restPt.lng, restPt.lat]);
      }
    }
    if (custPt) {
      if (!custMarkerRef.current) {
        custMarkerRef.current = new maplibregl.Marker({ element: makeMarkerEl('customer'), anchor: 'center' })
          .setLngLat([custPt.lng, custPt.lat])
          .addTo(map);
      } else {
        custMarkerRef.current.setLngLat([custPt.lng, custPt.lat]);
      }
    }

    if (livePt) {
      const target: [number, number] = [livePt.lng, livePt.lat];
      if (!courierMarkerRef.current) {
        animRef.current.from = target;
        animRef.current.to = target;
        animRef.current.current = target;
        courierMarkerRef.current = new maplibregl.Marker({ element: makeMarkerEl('courier', icon), anchor: 'center' })
          .setLngLat(target)
          .addTo(map);
      } else {
        if (animRef.current.raf !== null) window.cancelAnimationFrame(animRef.current.raf);
        animRef.current.from = animRef.current.current;
        animRef.current.to = target;
        animRef.current.startMs = performance.now();
        const duration = 3600;
        const step = (now: number) => {
          const p = Math.min(1, (now - animRef.current.startMs) / duration);
          const ease = 1 - Math.pow(1 - p, 3);
          const lng = animRef.current.from[0] + (animRef.current.to[0] - animRef.current.from[0]) * ease;
          const lat = animRef.current.from[1] + (animRef.current.to[1] - animRef.current.from[1]) * ease;
          animRef.current.current = [lng, lat];
          courierMarkerRef.current?.setLngLat([lng, lat]);
          if (p < 1) {
            animRef.current.raf = window.requestAnimationFrame(step);
          } else {
            animRef.current.raf = null;
          }
        };
        animRef.current.raf = window.requestAnimationFrame(step);
      }
    }

    if (!fittedRef.current) {
      const pts: Array<[number, number]> = [];
      if (livePt) pts.push([livePt.lng, livePt.lat]);
      if (restPt && courier.status === 'ASSIGNED') pts.push([restPt.lng, restPt.lat]);
      if (custPt) pts.push([custPt.lng, custPt.lat]);
      if (pts.length >= 2) {
        const bounds = new maplibregl.LngLatBounds(pts[0]!, pts[0]!);
        for (const p of pts.slice(1)) bounds.extend(p);
        map.fitBounds(bounds, { padding: 44, maxZoom: 16.5, duration: 500 });
        fittedRef.current = true;
      } else if (pts.length === 1) {
        map.easeTo({ center: pts[0]!, zoom: 15.8, duration: 400 });
        fittedRef.current = true;
      }
    }
  }, [courier.status, custPt, icon, livePt, restPt]);

  if (failed) return null;

  return (
    <div className={`courier-map-wrap${expanded ? ' expanded' : ''}`}>
      <div ref={boxRef} className="courier-map-canvas" />
      <button
        type="button"
        className="courier-map-expand"
        onClick={() => setExpanded(e => !e)}
        aria-label={expanded ? t('Xaritani kichraytirish') : t('Xaritani kattalashtirish')}
      >
        <Icon as={expanded ? Minimize2 : Maximize2} size={16} />
      </button>
    </div>
  );
}

export function CourierLiveCard({ courier, kind }: { courier: CourierLiveInfo; kind?: PlaceKind | undefined }) {
  const [driverFailed, setDriverFailed] = useState(false);
  const [vehicleFailed, setVehicleFailed] = useState(false);
  const [showVehicleBig, setShowVehicleBig] = useState(false);

  const name = courier.name ?? t('DS kuryer');
  const hue = nameHue(name);
  const actionText = actionStatus(courier, kind);
  const etaText = etaSummary(courier);
  const vehicleDesc = [courier.vehicleColor, courier.vehicleModel].filter(Boolean).join(' ')
    || transportLabel(courier.transport);
  const showMap = ['ASSIGNED', 'PICKED_UP'].includes(courier.status)
    && Boolean(courier.live || courier.mapPoints?.restaurant || courier.mapPoints?.customer);

  return (
    <div className="courier-live-card stack" role="status">
      <div className="courier-live-head">
        <div className="courier-live-status">
          <span className="courier-live-dot" aria-hidden />
          <strong>{actionText}</strong>
        </div>
        {etaText && <span className="courier-eta-pill">{etaText}</span>}
      </div>

      <div className="courier-profile-row">
        {courier.driverPhotoUrl && !driverFailed ? (
          <img
            className="courier-avatar"
            src={`${apiOrigin()}${courier.driverPhotoUrl}`}
            alt={name}
            onError={() => setDriverFailed(true)}
          />
        ) : (
          <div
            className="courier-avatar courier-avatar-empty"
            style={{ background: `linear-gradient(135deg, hsl(${hue} 55% 38%), hsl(${(hue + 35) % 360} 58% 48%))` }}
            aria-hidden
          >
            {initials(name)}
          </div>
        )}

        <div className="grow stack" style={{ gap: 4, minWidth: 0 }}>
          <div className="courier-name">{name}</div>
          {(vehicleDesc || courier.vehiclePlate) && (
            <div className="courier-vehicle-row">
              {vehicleDesc && <span className="sub small">{vehicleDesc}</span>}
              {courier.vehiclePlate && <span className="courier-plate">{courier.vehiclePlate}</span>}
            </div>
          )}
        </div>

        {courier.vehiclePhotoUrl && !vehicleFailed && (
          <button
            type="button"
            className="courier-vehicle-btn"
            onClick={() => setShowVehicleBig(s => !s)}
            aria-label={t('Transport rasmi')}
          >
            <img
              className="courier-vehicle-thumb"
              src={`${apiOrigin()}${courier.vehiclePhotoUrl}`}
              alt={vehicleDesc ?? t('Transport')}
              onError={() => setVehicleFailed(true)}
            />
          </button>
        )}
      </div>

      {showVehicleBig && courier.vehiclePhotoUrl && !vehicleFailed && (
        <img
          className="courier-vehicle-preview"
          src={`${apiOrigin()}${courier.vehiclePhotoUrl}`}
          alt={vehicleDesc ?? t('Transport')}
          onClick={() => setShowVehicleBig(false)}
        />
      )}

      {showMap && <CourierLiveMap courier={courier} />}

      {courier.phone && (
        <a className="btn secondary" href={`tel:${courier.phone}`}>
          <Icon as={Phone} size={18} />
          <span>{t('Kuryerga qo‘ng‘iroq qilish')} ({courier.phone})</span>
        </a>
      )}
    </div>
  );
}
