#!/usr/bin/env node
/**
 * Builds apps/customer-miniapp/public/map/paxtachi-places.json combining:
 *   1. Custom DS landmarks from data/paxtachi-landmarks.json (tier: "ds")
 *   2. OSM towns/villages, POIs, and named streets in MAP_BOUNDS (tiers: "town", "poi", "street")
 *
 * Usage:
 *   node scripts/build-paxtachi-places.mjs
 *   node scripts/build-paxtachi-places.mjs --input path/to/overpass-places.json
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DS_LANDMARKS_FILE = resolve(ROOT, 'data/paxtachi-landmarks.json');
const OUT_FILE = resolve(ROOT, 'apps/customer-miniapp/public/map/paxtachi-places.json');

const BBOX = [65.14, 39.69, 65.85, 40.19]; // [west, south, east, north]
const OVERPASS_ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6_371_000;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

function normalizeName(s) {
  return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function round5(n) {
  return Math.round(n * 1e5) / 1e5;
}

function classifyOsm(tags) {
  const amenity = tags.amenity?.trim().toLowerCase();
  const shop = tags.shop?.trim().toLowerCase();
  const building = tags.building?.trim().toLowerCase();
  const highway = tags.highway?.trim().toLowerCase();
  const leisure = tags.leisure?.trim().toLowerCase();
  const railway = tags.railway?.trim().toLowerCase();
  const place = tags.place?.trim().toLowerCase();
  const office = tags.office?.trim().toLowerCase();

  if (place && ['city', 'town', 'suburb', 'village', 'hamlet', 'quarter', 'neighbourhood', 'locality'].includes(place)) {
    return { tier: 'town', kind: 'VILLAGE' };
  }
  if (amenity === 'marketplace') return { tier: 'poi', kind: 'MARKET' };
  if (amenity === 'place_of_worship' || building === 'mosque') return { tier: 'poi', kind: 'MOSQUE' };
  if ((amenity && ['school', 'college', 'university', 'music_school'].includes(amenity)) || building === 'school') {
    return { tier: 'poi', kind: 'SCHOOL' };
  }
  if (amenity === 'kindergarten' || building === 'kindergarten') return { tier: 'poi', kind: 'KINDERGARTEN' };
  if (amenity === 'pharmacy') return { tier: 'poi', kind: 'PHARMACY' };
  if ((amenity && ['hospital', 'clinic', 'doctors', 'dentist'].includes(amenity)) || building === 'hospital') {
    return { tier: 'poi', kind: 'HOSPITAL' };
  }
  if (amenity === 'bank' || amenity === 'atm') return { tier: 'poi', kind: 'BANK' };
  if (amenity && ['cafe', 'restaurant', 'fast_food', 'bar'].includes(amenity)) return { tier: 'poi', kind: 'CAFE' };
  if (amenity === 'fuel' || amenity === 'charging_station') return { tier: 'poi', kind: 'GAS_STATION' };
  if (highway === 'bus_stop' || amenity === 'bus_station') return { tier: 'poi', kind: 'BUS_STOP' };
  if (shop === 'car_repair' || shop === 'tyres' || amenity === 'car_wash') return { tier: 'poi', kind: 'AUTO_SERVICE' };
  if (shop) return { tier: 'poi', kind: 'SHOP' };
  if (leisure && ['stadium', 'pitch', 'sports_centre', 'fitness_centre'].includes(leisure)) return { tier: 'poi', kind: 'SPORT' };
  if (leisure && ['park', 'garden', 'playground'].includes(leisure)) return { tier: 'poi', kind: 'PARK' };
  if (railway && ['station', 'halt', 'level_crossing'].includes(railway)) return { tier: 'poi', kind: 'JUNCTION' };
  if (building === 'industrial' || building === 'warehouse') return { tier: 'poi', kind: 'FACTORY' };
  if (building === 'apartments') return { tier: 'poi', kind: 'RESIDENTIAL' };
  if (office || (amenity && ['townhall', 'police', 'post_office', 'courthouse', 'public_building'].includes(amenity))) {
    return { tier: 'poi', kind: 'OFFICE' };
  }
  if (highway) return { tier: 'street', kind: 'STREET' };
  return { tier: 'poi', kind: 'OTHER' };
}

async function fetchOverpass() {
  const [west, south, east, north] = BBOX;
  const b = `${south},${west},${north},${east}`;
  const query = [
    '[out:json][timeout:60];',
    '(',
    `  nwr["place"]["name"](${b});`,
    `  nwr["amenity"]["name"](${b});`,
    `  nwr["shop"]["name"](${b});`,
    `  nwr["leisure"]["name"](${b});`,
    `  nwr["office"]["name"](${b});`,
    `  nwr["railway"]["name"](${b});`,
    `  nwr["highway"="bus_stop"]["name"](${b});`,
    `  nwr["building"~"^(mosque|school|hospital|kindergarten|apartments|industrial|warehouse)$"]["name"](${b});`,
    `  way["highway"]["name"](${b});`,
    ');',
    'out center tags;',
  ].join('\n');

  let lastErr = null;
  for (const url of OVERPASS_ENDPOINTS) {
    try {
      console.log(`Fetching OSM places from ${url}...`);
      const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
      if (!url.includes('maps.mail.ru')) {
        headers['User-Agent'] = 'DSDeliveryOfflineMap/1.0 (https://sultonxoja.uz)';
      }
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      const text = await res.text();
      if (!text.trim().startsWith('{')) throw new Error(`Non-JSON response: ${text.slice(0, 120)}`);
      const json = JSON.parse(text);
      if (json.error) throw new Error(`Overpass error: ${json.error}`);
      if (!Array.isArray(json.elements)) throw new Error('Invalid Overpass JSON');
      return json;
    } catch (err) {
      lastErr = err;
      console.warn(`Failed ${url}: ${err.message}`);
    }
  }
  throw lastErr ?? new Error('Overpass fetch failed');
}

function loadDsLandmarks() {
  const raw = JSON.parse(readFileSync(DS_LANDMARKS_FILE, 'utf8'));
  const list = Array.isArray(raw) ? raw : raw.landmarks ?? [];
  return list
    .filter(x => x && typeof x.name === 'string' && typeof x.lat === 'number' && typeof x.lng === 'number')
    .map((x, idx) => ({
      id: `ds:${idx}`,
      name: x.name.trim(),
      kind: typeof x.kind === 'string' ? x.kind : 'OTHER',
      lat: round5(x.lat),
      lng: round5(x.lng),
      tier: 'ds',
    }));
}

async function main() {
  const inputFlag = process.argv.indexOf('--input');
  let osm;
  if (inputFlag !== -1 && process.argv[inputFlag + 1]) {
    osm = JSON.parse(readFileSync(resolve(process.cwd(), process.argv[inputFlag + 1]), 'utf8'));
  } else {
    osm = await fetchOverpass();
  }

  const places = loadDsLandmarks();
  const seen = new Map(); // normName -> [{lat, lng, tier}]
  for (const p of places) {
    const k = normalizeName(p.name);
    if (!seen.has(k)) seen.set(k, []);
    seen.get(k).push({ lat: p.lat, lng: p.lng, tier: p.tier });
  }

  for (const el of osm.elements) {
    const tags = el.tags ?? {};
    const rawName = (tags['name:uz'] || tags.name || '').trim().replace(/\s+/g, ' ');
    if (!rawName || rawName.length < 2) continue;

    const lat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
    const lng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
    if (typeof lat !== 'number' || typeof lng !== 'number') continue;
    if (lng < BBOX[0] || lng > BBOX[2] || lat < BBOX[1] || lat > BBOX[3]) continue;

    const { tier, kind } = classifyOsm(tags);
    const norm = normalizeName(rawName);
    const dedupRadius = tier === 'street' ? 400 : 150;
    const existing = seen.get(norm) ?? [];
    if (existing.some(e => haversineMeters(e.lat, e.lng, lat, lng) <= dedupRadius)) continue;

    existing.push({ lat, lng, tier });
    seen.set(norm, existing);
    places.push({
      id: `osm:${el.type[0]}${el.id}`,
      name: rawName,
      kind,
      lat: round5(lat),
      lng: round5(lng),
      tier,
    });
  }

  const payload = JSON.stringify({ v: 1, places });
  mkdirSync(dirname(OUT_FILE), { recursive: true });
  writeFileSync(OUT_FILE, payload, 'utf8');

  const counts = { ds: 0, town: 0, poi: 0, street: 0 };
  for (const p of places) counts[p.tier] = (counts[p.tier] ?? 0) + 1;
  console.log(`Saved ${OUT_FILE} (${Math.round(Buffer.byteLength(payload, 'utf8') / 1024)} KB)`);
  console.log(`Total: ${places.length}`, counts);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
