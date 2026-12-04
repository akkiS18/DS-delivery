import { T, t } from '../i18n';
import { distanceMeters, type Landmark, type NearLandmark } from './landmarks';
import type { LatLng } from './mapConfig';

export interface LandmarkKindMeta {
  color: string;
  labelKey: string;
  svgPath: string;
}

export const KIND_META: Record<string, LandmarkKindMeta> = {
  MARKET: {
    color: '#EA580C',
    labelKey: T('Bozor'),
    svgPath: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4ZM3 6h18M16 10a4 4 0 0 1-8 0',
  },
  MOSQUE: {
    color: '#059669',
    labelKey: T('Masjid'),
    svgPath: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z',
  },
  SCHOOL: {
    color: '#2563EB',
    labelKey: T('Maktab'),
    svgPath: 'M22 10v6M2 10l10-5 10 5-10 5zM6 12v5c3 3 9 3 12 0v-5',
  },
  KINDERGARTEN: {
    color: '#DB2777',
    labelKey: T('Bog‘cha'),
    svgPath: 'M12 12c-2-2.67-4-4-6-4a4 4 0 1 0 0 8c2 0 4-1.33 6-4Zm0 0c2 2.67 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.33-6 4Z',
  },
  PHARMACY: {
    color: '#16A34A',
    labelKey: T('Dorixona'),
    svgPath: 'm10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7ZM8.5 8.5l7 7',
  },
  HOSPITAL: {
    color: '#DC2626',
    labelKey: T('Shifoxona'),
    svgPath: 'M11 2a2 2 0 0 0-2 2v5H4a2 2 0 0 0-2 2v2c0 1.1.9 2 2 2h5v5c0 1.1.9 2 2 2h2a2 2 0 0 0 2-2v-5h5a2 2 0 0 0 2-2v-2a2 2 0 0 0-2-2h-5V4a2 2 0 0 0-2-2h-2z',
  },
  BANK: {
    color: '#4F46E5',
    labelKey: T('Bank'),
    svgPath: 'M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2 2 7h20z',
  },
  SHOP: {
    color: '#D97706',
    labelKey: T('Do‘kon'),
    svgPath: 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10',
  },
  CAFE: {
    color: '#9333EA',
    labelKey: T('Kafe / choyxona'),
    svgPath: 'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7',
  },
  GAS_STATION: {
    color: '#0284C7',
    labelKey: T('Yoqilg‘i quyish'),
    svgPath: 'M3 22V6a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M3 22h11M14 13h2a2 2 0 0 1 2 2v3a2 2 0 0 0 2 2v-9l-3-3M6 8h5',
  },
  BUS_STOP: {
    color: '#0D9488',
    labelKey: T('Bekat'),
    svgPath: 'M8 6v6M15 6v6M2 12h19.6M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3M9 18h6',
  },
  OFFICE: {
    color: '#475569',
    labelKey: T('Idora'),
    svgPath: 'M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18ZM6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2M10 6h4M10 10h4M10 14h4M10 18h4',
  },
  VILLAGE: {
    color: '#65A30D',
    labelKey: T('Mahalla / Qishloq'),
    svgPath: 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0ZM12 7v6M9 10h6',
  },
  RESIDENTIAL: {
    color: '#0891B2',
    labelKey: T('Domlar / Turar joy'),
    svgPath: 'M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9v.01M9 12v.01M9 15v.01M9 18v.01',
  },
  JUNCTION: {
    color: '#CA8A04',
    labelKey: T('Chorraha / Pereyezd'),
    svgPath: 'M12 2v20M5 7h11l3 3-3 3H5z',
  },
  FACTORY: {
    color: '#57534E',
    labelKey: T('Zavod / Baza'),
    svgPath: 'M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7 5V8l-7 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z',
  },
  AUTO_SERVICE: {
    color: '#7C3AED',
    labelKey: T('Avtoservis / Moyka'),
    svgPath: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z',
  },
  SPORT: {
    color: '#10B981',
    labelKey: T('Sport / Stadion'),
    svgPath: 'M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0V2Z',
  },
  PARK: {
    color: '#22C55E',
    labelKey: T('Bog‘ / Ko‘ngilochar'),
    svgPath: 'M12 22v-7M17 14c0 2.5-2.2 4-5 4s-5-1.5-5-4c0-2 1.5-3.2 2-4.5C9.5 8 10 5 12 3c2 2 2.5 5 3 6.5.5 1.3 2 2.5 2 4.5Z',
  },
  OTHER: {
    color: '#6B7280',
    labelKey: T('Boshqa'),
    svgPath: 'M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
  },
};

export function landmarkMeta(kind: string): LandmarkKindMeta {
  return KIND_META[kind] ?? KIND_META.OTHER!;
}

export function filterLandmarks(
  list: readonly Landmark[],
  query: string,
  center: LatLng,
  limit = 8,
): NearLandmark[] {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? list.filter(l => {
        if (l.name.toLowerCase().includes(q)) return true;
        const lbl = t(landmarkMeta(l.kind).labelKey).toLowerCase();
        return lbl.includes(q);
      })
    : list;

  return filtered
    .map(l => ({ ...l, meters: distanceMeters(center, l) }))
    .sort((a, b) => a.meters - b.meters || a.name.localeCompare(b.name))
    .slice(0, limit);
}
