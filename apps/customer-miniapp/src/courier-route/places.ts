import { haversineMeters } from './router';

export type PlaceTier = 'town' | 'ds' | 'poi' | 'street';

export interface MapPlace {
  id: string;
  name: string;
  kind: string;
  lat: number;
  lng: number;
  tier: PlaceTier;
}

export interface PlacesFile {
  v: 1;
  places: MapPlace[];
}

export interface ServerLandmarkInput {
  id: string;
  name: string;
  kind: string;
  lat: number;
  lng: number;
}

const KIND_COLOR: Record<string, string> = {
  MARKET: '#EA580C',
  MOSQUE: '#059669',
  SCHOOL: '#2563EB',
  KINDERGARTEN: '#DB2777',
  PHARMACY: '#16A34A',
  HOSPITAL: '#DC2626',
  BANK: '#4F46E5',
  SHOP: '#D97706',
  CAFE: '#9333EA',
  GAS_STATION: '#0284C7',
  BUS_STOP: '#0D9488',
  OFFICE: '#475569',
  VILLAGE: '#65A30D',
  RESIDENTIAL: '#0891B2',
  JUNCTION: '#CA8A04',
  FACTORY: '#57534E',
  AUTO_SERVICE: '#7C3AED',
  SPORT: '#10B981',
  PARK: '#22C55E',
  STREET: '#475569',
  OTHER: '#6B7280',
};

export function placeColor(kind: string): string {
  return KIND_COLOR[kind] ?? KIND_COLOR.OTHER!;
}

const KIND_ICON_PATH: Record<string, string> = {
  MARKET: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4ZM3 6h18M16 10a4 4 0 0 1-8 0',
  MOSQUE: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z',
  SCHOOL: 'M22 10v6M2 10l10-5 10 5-10 5zM6 12v5c3 3 9 3 12 0v-5',
  KINDERGARTEN: 'M12 12c-2-2.67-4-4-6-4a4 4 0 1 0 0 8c2 0 4-1.33 6-4Zm0 0c2 2.67 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.33-6 4Z',
  PHARMACY: 'm10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7ZM8.5 8.5l7 7',
  HOSPITAL: 'M12 5v14M5 12h14',
  BANK: 'M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2 2 7h20z',
  SHOP: 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10',
  CAFE: 'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7',
  GAS_STATION: 'M3 22V6a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M3 22h11M14 13h2a2 2 0 0 1 2 2v3a2 2 0 0 0 2 2v-9l-3-3M6 8h5',
  BUS_STOP: 'M8 6v6M15 6v6M2 12h19.6M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3M9 18h6',
  OFFICE: 'M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z',
  VILLAGE: 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0ZM12 7v6M9 10h6',
  RESIDENTIAL: 'M3 21h18M5 21V7l8-4v18M19 21V11l-6-4',
  JUNCTION: 'M12 2v20M5 7h11l3 3-3 3H5z',
  FACTORY: 'M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7 5V8l-7 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z',
  AUTO_SERVICE: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z',
  SPORT: 'M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M18 2H6v7a6 6 0 0 0 12 0V2Z',
  PARK: 'M12 22v-7M17 14c0 2.5-2.2 4-5 4s-5-1.5-5-4c0-2 1.5-3.2 2-4.5C9.5 8 10 5 12 3c2 2 2.5 5 3 6.5.5 1.3 2 2.5 2 4.5Z',
  OTHER: 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
};

export function placeIconPath(kind: string): string {
  return KIND_ICON_PATH[kind] ?? KIND_ICON_PATH.OTHER!;
}

function normalizeName(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function mergePlaces(
  base: readonly MapPlace[],
  serverLandmarks: readonly ServerLandmarkInput[],
): MapPlace[] {
  if (serverLandmarks.length === 0) return [...base];

  const liveDs: MapPlace[] = serverLandmarks
    .filter(l => l && typeof l.name === 'string' && Number.isFinite(l.lat) && Number.isFinite(l.lng))
    .map(l => ({
      id: `live:${l.id}`,
      name: l.name.trim(),
      kind: l.kind || 'OTHER',
      lat: l.lat,
      lng: l.lng,
      tier: 'ds',
    }));

  const liveByNorm = new Map<string, MapPlace[]>();
  for (const p of liveDs) {
    const k = normalizeName(p.name);
    const list = liveByNorm.get(k);
    if (list) list.push(p);
    else liveByNorm.set(k, [p]);
  }

  const keptBase = base.filter(p => {
    const sameName = liveByNorm.get(normalizeName(p.name));
    if (!sameName) return true;
    return !sameName.some(l => haversineMeters(l, p) <= 150);
  });

  return [...liveDs, ...keptBase];
}

export function visiblePlacesForZoom(places: readonly MapPlace[], zoom: number): MapPlace[] {
  if (zoom < 11.5) return [];
  if (zoom < 13.4) return places.filter(p => p.tier === 'town');
  if (zoom < 14.8) return places.filter(p => p.tier === 'town' || p.tier === 'ds');
  return [...places];
}

export function placePriority(p: MapPlace, distPxFromCenter: number): number {
  switch (p.tier) {
    case 'ds':
      return distPxFromCenter * 0.4;
    case 'town':
      return distPxFromCenter * 0.5;
    case 'poi':
      return 120 + distPxFromCenter;
    case 'street':
      return 320 + distPxFromCenter;
  }
}

export function parseServerLandmarks(json: string): ServerLandmarkInput[] {
  try {
    const raw = JSON.parse(json) as unknown;
    const arr = Array.isArray(raw)
      ? raw
      : raw && typeof raw === 'object' && Array.isArray((raw as { landmarks?: unknown }).landmarks)
        ? (raw as { landmarks: unknown[] }).landmarks
        : [];
    const out: ServerLandmarkInput[] = [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      if (
        typeof o.id === 'string' &&
        typeof o.name === 'string' &&
        typeof o.lat === 'number' &&
        Number.isFinite(o.lat) &&
        typeof o.lng === 'number' &&
        Number.isFinite(o.lng)
      ) {
        out.push({
          id: o.id,
          name: o.name,
          kind: typeof o.kind === 'string' ? o.kind : 'OTHER',
          lat: o.lat,
          lng: o.lng,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}
