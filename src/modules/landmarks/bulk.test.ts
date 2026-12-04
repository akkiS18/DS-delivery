import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { createStudioServer } from '../../tools/landmark-studio.js';
import {
  formatLandmarksCsv,
  normalizeKind,
  normalizeName,
  parseCoordPair,
  parseLandmarkFile,
  planLandmarkImport,
  validateLandmarkItem,
} from './bulk.js';
import { AREA, KINDS, NOTE_RADIUS_METERS } from './geo.js';

test('normalizeName, normalizeKind, parseCoordPair, and validateLandmarkItem', () => {
  assert.equal(normalizeName('  Markaziy   bozor '), 'Markaziy bozor');
  assert.equal(normalizeName('x'), null);
  assert.equal(normalizeName('a'.repeat(61)), null);

  assert.equal(normalizeKind('market'), 'MARKET');
  assert.equal(normalizeKind('Bozor'), 'MARKET');
  assert.equal(normalizeKind("Do'kon"), 'SHOP');
  assert.equal(normalizeKind('Dökon'), 'SHOP');
  assert.equal(normalizeKind('Şifoxona'), 'HOSPITAL');
  assert.equal(normalizeKind('Bog‘cha'), 'KINDERGARTEN');
  assert.equal(normalizeKind('Mahalla'), 'VILLAGE');
  assert.equal(normalizeKind('Qishloq'), 'VILLAGE');
  assert.equal(normalizeKind('Domlar'), 'RESIDENTIAL');
  assert.equal(normalizeKind('Pereyezd'), 'JUNCTION');
  assert.equal(normalizeKind('Zavod'), 'FACTORY');
  assert.equal(normalizeKind('Moyka'), 'AUTO_SERVICE');
  assert.equal(normalizeKind('Stadion'), 'SPORT');
  assert.equal(normalizeKind('Park'), 'PARK');
  assert.equal(normalizeKind('unknown'), null);

  assert.deepEqual(parseCoordPair('40.03041234, 65.66729876'), { lat: 40.030412, lng: 65.667299 });
  assert.equal(parseCoordPair('65.6672, 40.0304'), null);

  assert.deepEqual(validateLandmarkItem({ name: 'Bozor', kind: 'MARKET', lat: 65.6672, lng: 40.0304 }), {
    ok: false,
    reason: 'COORDS_SWAPPED',
  });
  assert.deepEqual(validateLandmarkItem({ name: 'Bozor', kind: 'MARKET', lat: 41.3, lng: 69.2 }), {
    ok: false,
    reason: 'OUT_OF_AREA',
  });
  assert.deepEqual(validateLandmarkItem({ name: '  Markaziy  bozor ', kind: 'Bozor', lat: '40.0304123', lng: 65.6672123 }), {
    ok: true,
    item: { name: 'Markaziy bozor', kind: 'MARKET', lat: 40.030412, lng: 65.667212 },
  });
});

test('parseLandmarkFile handles JSON, invalid JSON, CSV with BOM/quotes/semicolon, and intra-file duplicates', () => {
  const fromArray = parseLandmarkFile(
    JSON.stringify([
      { name: 'Markaziy bozor', kind: 'MARKET', lat: 40.0304, lng: 65.6672 },
      { name: 'markaziy bozor', kind: 'SHOP', lat: 40.0305, lng: 65.6672 }, // ~11 m apart -> duplicate
      { name: 'Markaziy bozor', kind: 'MARKET', lat: 40.05, lng: 65.6672 }, // >2 km apart -> kept
    ]),
  );
  assert.equal(fromArray.errors.length, 0);
  assert.equal(fromArray.items.length, 2);
  assert.equal(fromArray.duplicatesInFile.length, 1);

  const fromObj = parseLandmarkFile(
    JSON.stringify({ landmarks: [{ name: 'Jome masjid', kind: 'Masjid', lat: 40.031, lng: 65.668 }] }),
  );
  assert.equal(fromObj.errors.length, 0);
  assert.equal(fromObj.items[0]?.kind, 'MOSQUE');

  const badJson = parseLandmarkFile('{ not json');
  assert.deepEqual(badJson.errors, [{ row: 1, reason: 'JSON_INVALID' }]);

  const csv = '\uFEFFname,kind,lat,lng\r\n"Bozor, markaziy",MARKET,40.0304,65.6672\r\nDorixona #1,Dorixona,40.032,65.669\r\n';
  const fromCsv = parseLandmarkFile(csv);
  assert.equal(fromCsv.errors.length, 0);
  assert.deepEqual(fromCsv.items, [
    { name: 'Bozor, markaziy', kind: 'MARKET', lat: 40.0304, lng: 65.6672 },
    { name: 'Dorixona #1', kind: 'PHARMACY', lat: 40.032, lng: 65.669 },
  ]);

  const semiCsv = 'nomi;turi;kenglik;uzunlik\nMaktab 1;Maktab;40.033;65.665\n';
  const fromSemi = parseLandmarkFile(semiCsv);
  assert.equal(fromSemi.errors.length, 0);
  assert.deepEqual(fromSemi.items, [{ name: 'Maktab 1', kind: 'SCHOOL', lat: 40.033, lng: 65.665 }]);
});

test('formatLandmarksCsv round-trips through parseLandmarkFile', () => {
  const input = [
    { name: 'Bozor, "Yangi"', kind: 'MARKET' as const, lat: 40.0304, lng: 65.6672 },
    { name: 'Kafe Chinar', kind: 'CAFE' as const, lat: 40.0315, lng: 65.6685 },
  ];
  const csv = formatLandmarksCsv(input);
  const parsed = parseLandmarkFile(csv);
  assert.equal(parsed.errors.length, 0);
  assert.deepEqual(parsed.items, input);
});

test('planLandmarkImport skips existing within 150 m, deduplicates, and enforces maxTotal', () => {
  const existing = [{ name: 'Markaziy bozor', lat: 40.0304, lng: 65.6672 }];
  const incoming = [
    { name: 'markaziy bozor', kind: 'MARKET' as const, lat: 40.0305, lng: 65.6672 }, // existing within 150 m
    { name: 'Markaziy bozor', kind: 'MARKET' as const, lat: 40.05, lng: 65.6672 }, // far -> create
    { name: 'Jome masjid', kind: 'MOSQUE' as const, lat: 40.032, lng: 65.668 }, // create
    { name: 'jome masjid', kind: 'MOSQUE' as const, lat: 40.0322, lng: 65.668 }, // duplicate in batch
    { name: 'Maktab 5', kind: 'SCHOOL' as const, lat: 40.035, lng: 65.67 }, // exceeds maxTotal=3
  ];

  const plan = planLandmarkImport(existing, incoming, 3);
  assert.equal(plan.toCreate.length, 2);
  assert.equal(plan.skippedExisting.length, 1);
  assert.equal(plan.skippedDuplicate.length, 1);
  assert.equal(plan.limitExceeded.length, 1);
});

let tmpDir = '';
let studioUrl = '';
let studioServer: ReturnType<typeof createStudioServer> | null = null;

before(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), 'ds-landmark-studio-'));
  const filePath = path.join(tmpDir, 'paxtachi.json');
  studioServer = createStudioServer({ filePath });
  await new Promise<void>(resolve => {
    studioServer!.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = studioServer.address();
  assert.ok(addr && typeof addr === 'object');
  studioUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (studioServer) {
    await new Promise<void>(resolve => studioServer!.close(() => resolve()));
  }
  if (tmpDir) {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('createStudioServer serves UI, safe vendor assets, config, and persists landmarks to disk', async () => {
  const htmlRes = await fetch(`${studioUrl}/`);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.match(html, /Paxtachi Xarita Studiyasi/);

  const jsRes = await fetch(`${studioUrl}/vendor/maplibre-gl/maplibre-gl.mjs`);
  assert.equal(jsRes.status, 200);
  assert.match(jsRes.headers.get('content-type') ?? '', /javascript/);

  const travRes = await fetch(`${studioUrl}/vendor/maplibre-gl/..%2F..%2Fpackage.json`);
  assert.equal(travRes.status, 404);

  const cfgRes = await fetch(`${studioUrl}/api/config`);
  assert.equal(cfgRes.status, 200);
  const cfg = (await cfgRes.json()) as { area: typeof AREA; kinds: readonly string[]; noteRadiusMeters: number };
  assert.deepEqual(cfg.area, AREA);
  assert.deepEqual(cfg.kinds, KINDS);
  assert.equal(cfg.kinds.length, 20);
  assert.equal(cfg.noteRadiusMeters, NOTE_RADIUS_METERS);

  const emptyRes = await fetch(`${studioUrl}/api/landmarks`);
  assert.equal(emptyRes.status, 200);
  const emptyJson = (await emptyRes.json()) as { exists: boolean; landmarks: unknown[] };
  assert.equal(emptyJson.exists, false);
  assert.deepEqual(emptyJson.landmarks, []);

  const badPut = await fetch(`${studioUrl}/api/landmarks`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ landmarks: [{ name: 'Toshkent', kind: 'MARKET', lat: 41.3, lng: 69.2 }] }),
  });
  assert.equal(badPut.status, 400);

  const payload = [
    { name: 'Markaziy bozor', kind: 'MARKET', lat: 40.0304, lng: 65.6672 },
    { name: '1-maktab', kind: 'SCHOOL', lat: 40.0321, lng: 65.6691 },
  ];
  const goodPut = await fetch(`${studioUrl}/api/landmarks`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ landmarks: payload }),
  });
  assert.equal(goodPut.status, 200);
  const putJson = (await goodPut.json()) as { ok: boolean; count: number };
  assert.equal(putJson.ok, true);
  assert.equal(putJson.count, 2);

  const reloadRes = await fetch(`${studioUrl}/api/landmarks`);
  assert.equal(reloadRes.status, 200);
  const reloadJson = (await reloadRes.json()) as { exists: boolean; landmarks: typeof payload };
  assert.equal(reloadJson.exists, true);
  assert.deepEqual(reloadJson.landmarks, payload);
});

test('createStudioServer /api/osm-pois caches Overpass results, supports ?refresh=1, and handles failures gracefully', async () => {
  const osmDir = await mkdtemp(path.join(os.tmpdir(), 'ds-landmark-osm-'));
  let calls = 0;
  let shouldFail = false;

  const srv = createStudioServer({
    filePath: path.join(osmDir, 'paxtachi.json'),
    osmCachePath: path.join(osmDir, 'osm-cache.json'),
    fetchOverpass: async () => {
      calls++;
      if (shouldFail) throw new Error('OVERPASS_DOWN');
      return {
        elements: [
          { type: 'node', id: 101, lat: 40.031, lon: 65.667, tags: { name: 'Markaziy masjid', amenity: 'place_of_worship' } },
        ],
      };
    },
  });

  await new Promise<void>(resolve => srv.listen(0, '127.0.0.1', () => resolve()));
  const addr = srv.address();
  assert.ok(addr && typeof addr === 'object');
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Live fetch when cache does not exist yet
    const r1 = await fetch(`${base}/api/osm-pois`);
    assert.equal(r1.status, 200);
    const j1 = (await r1.json()) as { ok: boolean; source: string; pois: Array<{ name: string; kind: string }> };
    assert.equal(j1.ok, true);
    assert.equal(j1.source, 'live');
    assert.equal(j1.pois.length, 1);
    assert.equal(j1.pois[0]?.kind, 'MOSQUE');
    assert.equal(calls, 1);

    // 2. Subsequent call serves from disk cache without calling Overpass
    const r2 = await fetch(`${base}/api/osm-pois`);
    assert.equal(r2.status, 200);
    const j2 = (await r2.json()) as { source: string; pois: unknown[] };
    assert.equal(j2.source, 'cache');
    assert.equal(j2.pois.length, 1);
    assert.equal(calls, 1);

    // 3. ?refresh=1 bypasses cache
    const r3 = await fetch(`${base}/api/osm-pois?refresh=1`);
    assert.equal(r3.status, 200);
    const j3 = (await r3.json()) as { source: string };
    assert.equal(j3.source, 'live');
    assert.equal(calls, 2);

    // 4. Refresh failure with existing cache falls back to stale cache
    shouldFail = true;
    const r4 = await fetch(`${base}/api/osm-pois?refresh=1`);
    assert.equal(r4.status, 200);
    const j4 = (await r4.json()) as { source: string; stale?: boolean; pois: unknown[] };
    assert.equal(j4.source, 'cache');
    assert.equal(j4.stale, true);
    assert.equal(j4.pois.length, 1);
  } finally {
    await new Promise<void>(resolve => srv.close(() => resolve()));
    await rm(osmDir, { recursive: true, force: true });
  }

  // 5. Failure without cache returns 502
  const emptyDir = await mkdtemp(path.join(os.tmpdir(), 'ds-landmark-osm-empty-'));
  const failSrv = createStudioServer({
    filePath: path.join(emptyDir, 'paxtachi.json'),
    osmCachePath: path.join(emptyDir, 'osm-cache.json'),
    fetchOverpass: async () => {
      throw new Error('OVERPASS_DOWN');
    },
  });
  await new Promise<void>(resolve => failSrv.listen(0, '127.0.0.1', () => resolve()));
  const failAddr = failSrv.address();
  assert.ok(failAddr && typeof failAddr === 'object');
  try {
    const r5 = await fetch(`http://127.0.0.1:${failAddr.port}/api/osm-pois`);
    assert.equal(r5.status, 502);
  } finally {
    await new Promise<void>(resolve => failSrv.close(() => resolve()));
    await rm(emptyDir, { recursive: true, force: true });
  }
});
