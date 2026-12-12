import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  mergePlaces,
  parseServerLandmarks,
  placePriority,
  visiblePlacesForZoom,
  type MapPlace,
  type PlacesFile,
} from '../src/courier-route/places';

const SAMPLE: MapPlace[] = [
  { id: 't1', name: 'Ziyovuddin', kind: 'VILLAGE', lat: 40.03, lng: 65.667, tier: 'town' },
  { id: 'ds1', name: 'Markaziy bozor', kind: 'MARKET', lat: 40.031, lng: 65.659, tier: 'ds' },
  { id: 'p1', name: 'Dorixona 24', kind: 'PHARMACY', lat: 40.032, lng: 65.665, tier: 'poi' },
  { id: 's1', name: 'Navoiy ko‘chasi', kind: 'STREET', lat: 40.033, lng: 65.666, tier: 'street' },
];

describe('courier-route places & zoom tiers', () => {
  it('filters tiers progressively by map zoom', () => {
    expect(visiblePlacesForZoom(SAMPLE, 11.0)).toHaveLength(0);
    expect(visiblePlacesForZoom(SAMPLE, 12.2).map(p => p.id)).toEqual(['t1']);
    expect(visiblePlacesForZoom(SAMPLE, 14.0).map(p => p.id)).toEqual(['t1', 'ds1']);
    expect(visiblePlacesForZoom(SAMPLE, 15.5).map(p => p.id)).toEqual(['t1', 'ds1', 'p1', 's1']);
  });

  it('merges live server DS landmarks and deduplicates same-name offline ones within 150 m', () => {
    const merged = mergePlaces(SAMPLE, [
      { id: 'srv-1', name: '  markaziy  bozor ', kind: 'MARKET', lat: 40.0311, lng: 65.6591 },
      { id: 'srv-2', name: 'Yangi Oshxona', kind: 'CAFE', lat: 40.029, lng: 65.670 },
    ]);
    expect(merged.some(p => p.id === 'ds1')).toBe(false);
    expect(merged.filter(p => p.tier === 'ds')).toHaveLength(2);
    expect(merged.find(p => p.id === 'live:srv-2')?.name).toBe('Yangi Oshxona');
  });

  it('prioritizes DS landmarks and towns ahead of POIs and streets', () => {
    const ds = SAMPLE[1]!;
    const poi = SAMPLE[2]!;
    const street = SAMPLE[3]!;
    expect(placePriority(ds, 100)).toBeLessThan(placePriority(poi, 100));
    expect(placePriority(poi, 100)).toBeLessThan(placePriority(street, 100));
  });

  it('parses valid server landmarks JSON safely', () => {
    expect(parseServerLandmarks('bad')).toEqual([]);
    const parsed = parseServerLandmarks(
      JSON.stringify({
        landmarks: [
          { id: '1', name: 'Bozor', kind: 'MARKET', lat: 40.03, lng: 65.66 },
          { id: 'bad', name: 'MissingLng', lat: 40.03 },
        ],
      }),
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.name).toBe('Bozor');
  });

  it('generated paxtachi-places.json contains both DS landmarks and OSM places/streets under 500 KB', () => {
    const file = resolve(__dirname, '../public/map/paxtachi-places.json');
    if (!existsSync(file)) return;
    const raw = readFileSync(file, 'utf8');
    expect(Buffer.byteLength(raw, 'utf8')).toBeLessThan(500 * 1024);
    const data = JSON.parse(raw) as PlacesFile;
    expect(data.v).toBe(1);
    expect(data.places.some(p => p.tier === 'ds')).toBe(true);
    expect(data.places.some(p => p.tier === 'town')).toBe(true);
    expect(data.places.some(p => p.tier === 'poi')).toBe(true);
    expect(data.places.some(p => p.tier === 'street')).toBe(true);
  });
});
