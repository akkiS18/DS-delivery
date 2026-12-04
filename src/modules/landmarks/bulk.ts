import { AREA, KINDS, NOTE_RADIUS_METERS, distanceMeters, inArea, isKind, type LandmarkKind, type LandmarkPoint } from './geo.js';

export const MAX_LANDMARKS = 1000;
export const DUPLICATE_RADIUS_METERS = 150;
export const TOWN_CENTER = { lat: 40.0304, lng: 65.6672 } as const;

export const KIND_LABELS: Record<LandmarkKind, string> = {
  MARKET: 'Bozor',
  MOSQUE: 'Masjid',
  SCHOOL: 'Maktab',
  KINDERGARTEN: 'Bog‘cha',
  PHARMACY: 'Dorixona',
  HOSPITAL: 'Shifoxona',
  BANK: 'Bank',
  SHOP: 'Do‘kon',
  CAFE: 'Kafe / choyxona',
  GAS_STATION: 'Yoqilg‘i quyish',
  BUS_STOP: 'Bekat',
  OFFICE: 'Idora',
  VILLAGE: 'Mahalla / Qishloq',
  RESIDENTIAL: 'Domlar / Turar joy',
  JUNCTION: 'Chorraha / Pereyezd',
  FACTORY: 'Zavod / Baza',
  AUTO_SERVICE: 'Avtoservis / Moyka',
  SPORT: 'Sport / Stadion',
  PARK: 'Bog‘ / Ko‘ngilochar',
  OTHER: 'Boshqa',
};

export interface BulkLandmarkInput {
  name: string;
  kind: LandmarkKind;
  lat: number;
  lng: number;
}

const stripApostrophes = (s: string): string => s.replace(/['‘’`ʻʼ]/g, '');

const KIND_ALIAS: Record<string, LandmarkKind> = (() => {
  const map: Record<string, LandmarkKind> = {};
  const add = (kind: LandmarkKind, ...aliases: string[]) => {
    for (const a of aliases) {
      map[stripApostrophes(a.trim().toLowerCase())] = kind;
    }
  };
  add('MARKET', 'bozor', 'market');
  add('MOSQUE', 'masjid', 'mosque');
  add('SCHOOL', 'maktab', 'school');
  add('KINDERGARTEN', 'bogcha', 'boğça', 'kindergarten');
  add('PHARMACY', 'dorixona', 'apteka', 'pharmacy');
  add('HOSPITAL', 'shifoxona', 'şifoxona', 'poliklinika', 'hospital');
  add('BANK', 'bank');
  add('SHOP', 'dokon', 'dökon', 'magazin', 'shop');
  add('CAFE', 'kafe / choyxona', 'kafe / çoyxona', 'kafe', 'choyxona', 'çoyxona', 'oshxona', 'oşxona', 'cafe');
  add('GAS_STATION', 'yoqilgi quyish', 'yoqilği quyiş', 'zapravka', 'azs', 'gas_station', 'gas station');
  add('BUS_STOP', 'bekat', 'avtobekat', 'bus_stop', 'bus stop');
  add('OFFICE', 'idora', 'hokimiyat', 'office');
  add('VILLAGE', 'mahalla / qishloq', 'mahalla / qişloq', 'mahalla', 'qishloq', 'qişloq', 'mfy', 'village');
  add('RESIDENTIAL', 'domlar / turar joy', 'domlar', 'dom', 'turar joy', 'kvartira', 'residential');
  add('JUNCTION', 'chorraha / pereyezd', 'çorraha / pereyezd', 'chorraha', 'çorraha', 'pereyezd', 'perezd', 'krug', 'koprik', 'köprik', 'junction');
  add('FACTORY', 'zavod / baza', 'zavod', 'baza', 'fabrika', 'korxona', 'factory');
  add('AUTO_SERVICE', 'avtoservis / moyka', 'avtoservis', 'moyka', 'ustaxona', 'moshin ustaxona', 'shinomontaj', 'auto_service', 'auto service');
  add('SPORT', 'sport / stadion', 'sport', 'stadion', 'gazon', 'sport zal');
  add('PARK', 'bog / kongilochar', 'boğ / köngiloçar', 'bog', 'boğ', 'park', 'istirohat bogi', 'game club', 'oyin klubi');
  add('OTHER', 'boshqa', 'boşqa', 'other');
  return map;
})();

export function normalizeName(raw: string): string | null {
  const s = raw.trim().replace(/\s+/g, ' ');
  return s.length >= 2 && s.length <= 60 ? s : null;
}

export function normalizeKind(raw: string): LandmarkKind | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (isKind(upper)) return upper;
  const key = stripApostrophes(trimmed.toLowerCase()).replace(/\s+/g, ' ');
  return KIND_ALIAS[key] ?? null;
}

export const roundCoord = (n: number): number => Number(n.toFixed(6));

export function parseCoordPair(text: string): { lat: number; lng: number } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(/[\s,;]+/).filter(Boolean);
  if (parts.length !== 2) return null;
  const lat = Number(parts[0]);
  const lng = Number(parts[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const rounded = { lat: roundCoord(lat), lng: roundCoord(lng) };
  return inArea(rounded) ? rounded : null;
}

export function validateLandmarkItem(raw: {
  name?: unknown;
  kind?: unknown;
  lat?: unknown;
  lng?: unknown;
}): { ok: true; item: BulkLandmarkInput } | { ok: false; reason: string } {
  if (typeof raw.name !== 'string') return { ok: false, reason: 'NAME_INVALID' };
  const name = normalizeName(raw.name);
  if (!name) return { ok: false, reason: 'NAME_INVALID' };

  if (typeof raw.kind !== 'string') return { ok: false, reason: 'KIND_INVALID' };
  const kind = normalizeKind(raw.kind);
  if (!kind) return { ok: false, reason: 'KIND_INVALID' };

  const lat = typeof raw.lat === 'number' ? raw.lat : typeof raw.lat === 'string' && raw.lat.trim() ? Number(raw.lat) : NaN;
  const lng = typeof raw.lng === 'number' ? raw.lng : typeof raw.lng === 'string' && raw.lng.trim() ? Number(raw.lng) : NaN;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { ok: false, reason: 'COORDS_INVALID' };

  const p = { lat: roundCoord(lat), lng: roundCoord(lng) };
  if (!inArea(p)) {
    if (inArea({ lat: p.lng, lng: p.lat })) return { ok: false, reason: 'COORDS_SWAPPED' };
    return { ok: false, reason: 'OUT_OF_AREA' };
  }

  return { ok: true, item: { name, kind, lat: p.lat, lng: p.lng } };
}

export function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/).find(l => l.trim().length > 0) ?? '';
  const delimiter = firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some(c => c.trim().length > 0)) rows.push(row);
      row = [];
    } else if (ch === '\n') {
      row.push(cell);
      cell = '';
      if (row.some(c => c.trim().length > 0)) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }

  row.push(cell);
  if (row.some(c => c.trim().length > 0)) rows.push(row);
  return rows;
}

function isSameLandmark(a: { name: string; lat: number; lng: number }, b: { name: string; lat: number; lng: number }): boolean {
  return a.name.toLowerCase() === b.name.toLowerCase() && distanceMeters(a, b) <= DUPLICATE_RADIUS_METERS;
}

export function parseLandmarkFile(text: string): {
  items: BulkLandmarkInput[];
  duplicatesInFile: Array<{ row: number; name: string }>;
  errors: Array<{ row: number; reason: string }>;
} {
  const clean = text.replace(/^\uFEFF/, '').trimStart();
  const items: BulkLandmarkInput[] = [];
  const duplicatesInFile: Array<{ row: number; name: string }> = [];
  const errors: Array<{ row: number; reason: string }> = [];

  if (!clean) return { items, duplicatesInFile, errors };

  const acceptItem = (row: number, raw: { name?: unknown; kind?: unknown; lat?: unknown; lng?: unknown }) => {
    const res = validateLandmarkItem(raw);
    if (!res.ok) {
      errors.push({ row, reason: res.reason });
      return;
    }
    if (items.some(existing => isSameLandmark(existing, res.item))) {
      duplicatesInFile.push({ row, name: res.item.name });
      return;
    }
    items.push(res.item);
  };

  if (clean.startsWith('[') || clean.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(clean);
    } catch {
      return { items: [], duplicatesInFile: [], errors: [{ row: 1, reason: 'JSON_INVALID' }] };
    }
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { landmarks?: unknown }).landmarks)
        ? (parsed as { landmarks: unknown[] }).landmarks
        : null;
    if (!list) {
      return { items: [], duplicatesInFile: [], errors: [{ row: 1, reason: 'JSON_SHAPE_INVALID' }] };
    }
    list.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object') {
        errors.push({ row: idx + 1, reason: 'ROW_INVALID' });
        return;
      }
      const r = entry as Record<string, unknown>;
      acceptItem(idx + 1, { name: r.name, kind: r.kind, lat: r.lat, lng: r.lng });
    });
    return { items, duplicatesInFile, errors };
  }

  const rows = parseCsvRows(clean);
  if (rows.length === 0) return { items, duplicatesInFile, errors };

  let startIndex = 0;
  const first = rows[0]!;
  if (
    first.length >= 3 &&
    (/^(name|nomi|nom)$/i.test(first[0]?.trim() ?? '') || /^(lat|kenglik)$/i.test(first[2]?.trim() ?? ''))
  ) {
    startIndex = 1;
  }

  for (let i = startIndex; i < rows.length; i++) {
    const cols = rows[i]!;
    if (cols.length < 4) {
      errors.push({ row: i + 1, reason: 'CSV_COLUMNS_INVALID' });
      continue;
    }
    acceptItem(i + 1, { name: cols[0], kind: cols[1], lat: cols[2], lng: cols[3] });
  }

  return { items, duplicatesInFile, errors };
}

export function planLandmarkImport(
  existing: ReadonlyArray<Pick<LandmarkPoint, 'name' | 'lat' | 'lng'>>,
  incoming: readonly BulkLandmarkInput[],
  maxTotal = MAX_LANDMARKS,
): {
  toCreate: BulkLandmarkInput[];
  skippedExisting: BulkLandmarkInput[];
  skippedDuplicate: BulkLandmarkInput[];
  limitExceeded: BulkLandmarkInput[];
} {
  const toCreate: BulkLandmarkInput[] = [];
  const skippedExisting: BulkLandmarkInput[] = [];
  const skippedDuplicate: BulkLandmarkInput[] = [];
  const limitExceeded: BulkLandmarkInput[] = [];

  for (const item of incoming) {
    if (existing.some(e => isSameLandmark(e, item))) {
      skippedExisting.push(item);
      continue;
    }
    if (toCreate.some(c => isSameLandmark(c, item))) {
      skippedDuplicate.push(item);
      continue;
    }
    if (existing.length + toCreate.length >= maxTotal) {
      limitExceeded.push(item);
      continue;
    }
    toCreate.push(item);
  }

  return { toCreate, skippedExisting, skippedDuplicate, limitExceeded };
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function formatLandmarksCsv(items: readonly BulkLandmarkInput[]): string {
  const lines = ['name,kind,lat,lng'];
  for (const item of items) {
    lines.push([
      escapeCsvCell(item.name),
      escapeCsvCell(item.kind),
      String(roundCoord(item.lat)),
      String(roundCoord(item.lng)),
    ].join(','));
  }
  return `\uFEFF${lines.join('\n')}\n`;
}

export { AREA, KINDS, NOTE_RADIUS_METERS };
