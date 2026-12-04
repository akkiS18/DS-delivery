import { DUPLICATE_RADIUS_METERS, normalizeName, roundCoord } from './bulk.js';
import { AREA, distanceMeters, inArea, type LandmarkKind } from './geo.js';

export interface OsmCandidate {
  osmId: string;
  name: string;
  kind: LandmarkKind;
  lat: number;
  lng: number;
  osmTag: string;
}

export function buildOverpassQuery(area = AREA): string {
  const bbox = `${area.south},${area.west},${area.north},${area.east}`;
  return [
    '[out:json][timeout:25];',
    '(',
    `  nwr["amenity"]["name"](${bbox});`,
    `  nwr["shop"]["name"](${bbox});`,
    `  nwr["place"]["name"](${bbox});`,
    `  nwr["leisure"]["name"](${bbox});`,
    `  nwr["office"]["name"](${bbox});`,
    `  nwr["railway"]["name"](${bbox});`,
    `  nwr["highway"="bus_stop"]["name"](${bbox});`,
    `  nwr["public_transport"]["name"](${bbox});`,
    `  nwr["man_made"="works"]["name"](${bbox});`,
    `  nwr["landuse"="industrial"]["name"](${bbox});`,
    `  nwr["building"~"^(mosque|school|hospital|kindergarten|apartments|industrial|warehouse)$"]["name"](${bbox});`,
    ');',
    'out center tags;',
  ].join('\n');
}

export function mapOsmTagsToKind(tags: Record<string, string>): { kind: LandmarkKind; osmTag: string } {
  const amenity = tags.amenity?.trim().toLowerCase();
  const shop = tags.shop?.trim().toLowerCase();
  const building = tags.building?.trim().toLowerCase();
  const highway = tags.highway?.trim().toLowerCase();
  const publicTransport = tags.public_transport?.trim().toLowerCase();
  const leisure = tags.leisure?.trim().toLowerCase();
  const railway = tags.railway?.trim().toLowerCase();
  const landuse = tags.landuse?.trim().toLowerCase();
  const manMade = tags.man_made?.trim().toLowerCase();
  const place = tags.place?.trim().toLowerCase();
  const office = tags.office?.trim().toLowerCase();

  if (amenity === 'marketplace') return { kind: 'MARKET', osmTag: 'amenity=marketplace' };
  if (amenity === 'place_of_worship' || building === 'mosque') {
    return { kind: 'MOSQUE', osmTag: amenity === 'place_of_worship' ? 'amenity=place_of_worship' : 'building=mosque' };
  }
  if (amenity && ['school', 'college', 'university', 'music_school'].includes(amenity)) {
    return { kind: 'SCHOOL', osmTag: `amenity=${amenity}` };
  }
  if (building === 'school') return { kind: 'SCHOOL', osmTag: 'building=school' };
  if (amenity === 'kindergarten' || building === 'kindergarten') {
    return { kind: 'KINDERGARTEN', osmTag: amenity === 'kindergarten' ? 'amenity=kindergarten' : 'building=kindergarten' };
  }
  if (amenity === 'pharmacy') return { kind: 'PHARMACY', osmTag: 'amenity=pharmacy' };
  if (amenity && ['hospital', 'clinic', 'doctors', 'dentist'].includes(amenity)) {
    return { kind: 'HOSPITAL', osmTag: `amenity=${amenity}` };
  }
  if (building === 'hospital') return { kind: 'HOSPITAL', osmTag: 'building=hospital' };
  if (amenity === 'bank' || amenity === 'atm') return { kind: 'BANK', osmTag: `amenity=${amenity}` };
  if (amenity && ['cafe', 'restaurant', 'fast_food', 'bar'].includes(amenity)) {
    return { kind: 'CAFE', osmTag: `amenity=${amenity}` };
  }
  if (amenity === 'fuel' || amenity === 'charging_station') return { kind: 'GAS_STATION', osmTag: `amenity=${amenity}` };
  if (
    highway === 'bus_stop' ||
    (publicTransport && ['platform', 'stop_position', 'station'].includes(publicTransport)) ||
    amenity === 'bus_station'
  ) {
    const osmTag =
      highway === 'bus_stop'
        ? 'highway=bus_stop'
        : amenity === 'bus_station'
          ? 'amenity=bus_station'
          : `public_transport=${publicTransport}`;
    return { kind: 'BUS_STOP', osmTag };
  }
  if (shop === 'car_repair' || shop === 'tyres' || amenity === 'car_wash') {
    return { kind: 'AUTO_SERVICE', osmTag: amenity === 'car_wash' ? 'amenity=car_wash' : `shop=${shop}` };
  }
  if (shop) return { kind: 'SHOP', osmTag: `shop=${shop}` };
  if (leisure && ['stadium', 'pitch', 'sports_centre', 'fitness_centre'].includes(leisure)) {
    return { kind: 'SPORT', osmTag: `leisure=${leisure}` };
  }
  if (leisure && ['park', 'garden', 'playground', 'amusement_arcade'].includes(leisure)) {
    return { kind: 'PARK', osmTag: `leisure=${leisure}` };
  }
  if ((railway && ['level_crossing', 'station', 'halt'].includes(railway)) || highway === 'mini_roundabout') {
    return { kind: 'JUNCTION', osmTag: highway === 'mini_roundabout' ? 'highway=mini_roundabout' : `railway=${railway}` };
  }
  if (landuse === 'industrial' || manMade === 'works' || building === 'industrial' || building === 'warehouse') {
    const osmTag =
      landuse === 'industrial'
        ? 'landuse=industrial'
        : manMade === 'works'
          ? 'man_made=works'
          : `building=${building}`;
    return { kind: 'FACTORY', osmTag };
  }
  if (building === 'apartments' || landuse === 'residential') {
    return { kind: 'RESIDENTIAL', osmTag: building === 'apartments' ? 'building=apartments' : 'landuse=residential' };
  }
  if (place && ['village', 'hamlet', 'suburb', 'neighbourhood', 'quarter', 'town', 'locality'].includes(place)) {
    return { kind: 'VILLAGE', osmTag: `place=${place}` };
  }
  if ((amenity && ['townhall', 'police', 'post_office', 'courthouse', 'public_building'].includes(amenity)) || office) {
    return { kind: 'OFFICE', osmTag: office ? `office=${office}` : `amenity=${amenity}` };
  }

  const fallbackKey = Object.keys(tags).find(k => !k.startsWith('name') && k !== 'source');
  return { kind: 'OTHER', osmTag: fallbackKey ? `${fallbackKey}=${tags[fallbackKey]}` : 'other' };
}

export function parseOverpassResponse(raw: unknown): OsmCandidate[] {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { elements?: unknown }).elements)) {
    return [];
  }

  const elements = (raw as { elements: unknown[] }).elements;
  const seenIds = new Set<string>();
  const out: OsmCandidate[] = [];

  for (const el of elements) {
    if (!el || typeof el !== 'object') continue;
    const rec = el as Record<string, unknown>;
    const type = typeof rec.type === 'string' ? rec.type : '';
    const id = typeof rec.id === 'number' || typeof rec.id === 'string' ? String(rec.id) : '';
    if (!type || !id) continue;

    const osmId = `${type}/${id}`;
    if (seenIds.has(osmId)) continue;

    const center = rec.center && typeof rec.center === 'object' ? (rec.center as Record<string, unknown>) : null;
    const rawLat = typeof rec.lat === 'number' ? rec.lat : typeof center?.lat === 'number' ? center.lat : NaN;
    const rawLng = typeof rec.lon === 'number' ? rec.lon : typeof center?.lon === 'number' ? center.lon : NaN;
    if (!Number.isFinite(rawLat) || !Number.isFinite(rawLng)) continue;

    const lat = roundCoord(rawLat);
    const lng = roundCoord(rawLng);
    if (!inArea({ lat, lng })) continue;

    const rawTags = rec.tags && typeof rec.tags === 'object' ? (rec.tags as Record<string, unknown>) : null;
    if (!rawTags) continue;

    const tags: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawTags)) {
      if (typeof v === 'string') tags[k] = v;
    }

    const rawName = tags['name:uz'] ?? tags.name ?? tags['name:ru'];
    if (!rawName) continue;
    const name = normalizeName(rawName);
    if (!name) continue;

    if (out.some(existing => existing.name.toLowerCase() === name.toLowerCase() && distanceMeters(existing, { lat, lng }) <= DUPLICATE_RADIUS_METERS)) {
      continue;
    }

    const { kind, osmTag } = mapOsmTagsToKind(tags);
    seenIds.add(osmId);
    out.push({ osmId, name, kind, lat, lng, osmTag });
  }

  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}
