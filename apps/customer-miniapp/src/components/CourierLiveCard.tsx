import { Maximize2, Minimize2, Phone } from 'lucide-react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { MAP_BOUNDS, TOWN_CENTER } from '../lib/mapConfig';
import { buildVectorStyle, isDarkTheme, loadPaxtachiArchive } from '../lib/pmtilesMap';
import { apiOrigin } from '../lib/platform';
import { initials, nameHue } from '../lib/rating';
import type { CourierLiveInfo } from '../lib/types';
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

function transportEmoji(transport: string | null | undefined): string {
  switch (transport) {
    case 'CAR': return '🚗';
    case 'MOTO': return '🛵';
    case 'BIKE': return '🚲';
    default: return '🚶';
  }
}

function transportLabelKey(transport: string | null | undefined): string | null {
  switch (transport) {
    case 'CAR': return 'Mashina';
    case 'MOTO': return 'Skuter / Moto';
    case 'BIKE': return 'Velosiped';
    case 'FOOT': return 'Piyoda kuryer';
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

function actionStatusKey(courier: CourierLiveInfo): string {
  if (courier.arrivedAt) return 'Kuryer manzilingizga yetib keldi';
  if (courier.status === 'PICKED_UP') return 'Taomni oldi, sizga kelyapti';
  if (courier.status === 'ASSIGNED') return 'Restoranga ketyapti';
  return 'Kuryer biriktirildi';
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

function makeMarkerEl(kind: 'restaurant' | 'customer' | 'courier', emoji = '🛵'): HTMLDivElement {
  const el = document.createElement('div');
  if (kind === 'courier') {
    el.className = 'courier-map-pin courier';
    el.innerHTML = `<span class="courier-pin-pulse"></span><span class="courier-pin-core">${emoji}</span>`;
  } else if (kind === 'restaurant') {
    el.className = 'courier-map-pin rest';
    el.textContent = '🍽️';
  } else {
    el.className = 'courier-map-pin cust';
    el.textContent = '🏠';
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
  const emoji = transportEmoji(courier.transport);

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
        courierMarkerRef.current = new maplibregl.Marker({ element: makeMarkerEl('courier', emoji), anchor: 'center' })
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
  }, [courier.status, custPt, emoji, livePt, restPt]);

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

export function CourierLiveCard({ courier }: { courier: CourierLiveInfo }) {
  const [driverFailed, setDriverFailed] = useState(false);
  const [vehicleFailed, setVehicleFailed] = useState(false);
  const [showVehicleBig, setShowVehicleBig] = useState(false);

  const name = courier.name ?? t('DS kuryer');
  const hue = nameHue(name);
  const actionText = t(actionStatusKey(courier));
  const etaText = etaSummary(courier);
  const vehicleDesc = [courier.vehicleColor, courier.vehicleModel].filter(Boolean).join(' ')
    || (transportLabelKey(courier.transport) ? t(transportLabelKey(courier.transport)!) : null);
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
              {vehicleDesc && <span className="sub small">{transportEmoji(courier.transport)} {vehicleDesc}</span>}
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
