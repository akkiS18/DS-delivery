import assert from 'node:assert/strict';
import test from 'node:test';
import { AREA } from './geo.js';
import { buildOverpassQuery, mapOsmTagsToKind, parseOverpassResponse } from './osm.js';

test('buildOverpassQuery targets AREA bounds and asks for center + tags', () => {
  const q = buildOverpassQuery();
  const bbox = `${AREA.south},${AREA.west},${AREA.north},${AREA.east}`;
  assert.ok(q.includes(bbox), 'includes AREA bounding box');
  assert.ok(q.includes('out center tags;'), 'includes out center tags');
});

test('mapOsmTagsToKind maps OSM tags to DS landmark kinds', () => {
  assert.deepEqual(mapOsmTagsToKind({ place: 'village', name: 'Sverdlov' }), { kind: 'VILLAGE', osmTag: 'place=village' });
  assert.deepEqual(mapOsmTagsToKind({ amenity: 'school', name: '22-maktab' }), { kind: 'SCHOOL', osmTag: 'amenity=school' });
  assert.deepEqual(mapOsmTagsToKind({ amenity: 'place_of_worship', name: 'Masjid' }), {
    kind: 'MOSQUE',
    osmTag: 'amenity=place_of_worship',
  });
  assert.deepEqual(mapOsmTagsToKind({ shop: 'car_repair', name: 'Ustaxona' }), {
    kind: 'AUTO_SERVICE',
    osmTag: 'shop=car_repair',
  });
  assert.deepEqual(mapOsmTagsToKind({ leisure: 'stadium', name: 'Paxtakor' }), {
    kind: 'SPORT',
    osmTag: 'leisure=stadium',
  });
  assert.deepEqual(mapOsmTagsToKind({ leisure: 'park', name: 'Yoshlar bogi' }), {
    kind: 'PARK',
    osmTag: 'leisure=park',
  });
  assert.deepEqual(mapOsmTagsToKind({ railway: 'level_crossing', name: 'Perezd' }), {
    kind: 'JUNCTION',
    osmTag: 'railway=level_crossing',
  });
  assert.deepEqual(mapOsmTagsToKind({ landuse: 'industrial', name: 'Paxta zavod' }), {
    kind: 'FACTORY',
    osmTag: 'landuse=industrial',
  });
  assert.deepEqual(mapOsmTagsToKind({ building: 'apartments', name: 'RTZ domlari' }), {
    kind: 'RESIDENTIAL',
    osmTag: 'building=apartments',
  });
  assert.deepEqual(mapOsmTagsToKind({ tourism: 'viewpoint', name: 'Tepa' }), {
    kind: 'OTHER',
    osmTag: 'tourism=viewpoint',
  });
});

test('parseOverpassResponse handles nodes/ways, name:uz preference, bounds, and 150m deduplication', () => {
  const res = parseOverpassResponse({
    elements: [
      {
        type: 'node',
        id: 1,
        lat: 40.0304123,
        lon: 65.6672123,
        tags: { name: 'Центральный рынок', 'name:uz': 'Markaziy bozor', amenity: 'marketplace' },
      },
      {
        type: 'way',
        id: 2,
        center: { lat: 40.03045, lon: 65.66725 },
        tags: { name: 'markaziy bozor', shop: 'supermarket' }, // duplicate within 150 m
      },
      {
        type: 'way',
        id: 3,
        center: { lat: 40.0332, lon: 65.6718 },
        tags: { name: '22-maktab', building: 'school' },
      },
      {
        type: 'node',
        id: 4,
        lat: 41.3,
        lon: 69.2, // Tashkent (outside AREA)
        tags: { name: 'Toshkent', place: 'city' },
      },
      {
        type: 'node',
        id: 5,
        lat: 40.031,
        lon: 65.668,
        tags: { amenity: 'pharmacy' }, // no name
      },
    ],
  });

  assert.equal(res.length, 2);
  assert.deepEqual(res[0], {
    osmId: 'way/3',
    name: '22-maktab',
    kind: 'SCHOOL',
    lat: 40.0332,
    lng: 65.6718,
    osmTag: 'building=school',
  });
  assert.deepEqual(res[1], {
    osmId: 'node/1',
    name: 'Markaziy bozor',
    kind: 'MARKET',
    lat: 40.030412,
    lng: 65.667212,
    osmTag: 'amenity=marketplace',
  });
});
