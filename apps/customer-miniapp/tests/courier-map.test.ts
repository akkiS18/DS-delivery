import { describe, expect, it } from 'vitest';
import { isStale, markerLabel, parseBoard } from '../src/courier-map/board';

describe('couriers map data', () => {
  it('keeps good couriers and zones, skips broken items and points outside the district', () => {
    const b = parseBoard(JSON.stringify({
      couriers: [
        { id: 'a', name: 'Aziz', state: 'DELIVERING', lat: 40.03, lng: 65.66, ageSec: 5, orders: 2 },
        { id: 'b', name: 'Tashkent', state: 'ONLINE', lat: 41.3, lng: 69.2, ageSec: 5, orders: 0 },
        { id: 'c', name: 'No GPS', state: 'ONLINE', lat: null, lng: 65.6 },
        { id: 'd', name: 'Odd', state: 'WHAT', lat: 40.02, lng: 65.6, ageSec: 400 },
      ],
      zones: [{ name: 'Markaz', polygon: [[40, 65.6], [40.01, 65.6], [40.01, 65.61]] }, { name: 'Bad', polygon: [[40, 65.6]] }],
    }))!;
    expect(b.couriers.map(c => c.id)).toEqual(['a', 'd']);
    expect(b.couriers[1]!.state).toBe('ONLINE');
    expect(b.zones.map(z => z.name)).toEqual(['Markaz']);
    expect(markerLabel(b.couriers[0]!)).toBe('Aziz • 2 ta');
    expect(markerLabel(b.couriers[1]!)).toBe('Odd');
    expect(isStale(b.couriers[0]!)).toBe(false);
    expect(isStale(b.couriers[1]!)).toBe(true);
  });
  it('bad JSON is ignored', () => {
    expect(parseBoard('{')).toBeNull();
    expect(parseBoard('null')).toBeNull();
    expect(parseBoard('{}')).toEqual({ couriers: [], zones: [] });
  });
});
