import { describe, expect, it } from 'vitest';
import { addressHint, autoAddress, distanceMeters, nearbyLandmarks, roundedMeters, type Landmark } from '../src/lib/landmarks';

const L = (id: string, name: string, lat: number, lng: number): Landmark => ({ id, name, kind: 'OTHER', lat, lng });
const me = { lat: 40.03, lng: 65.667 };

describe('landmark distance', () => {
  it('0.001 degrees of latitude is about 111 m; the same point is 0', () => {
    expect(Math.abs(distanceMeters(me, { lat: 40.031, lng: 65.667 }) - 111.2)).toBeLessThan(1);
    expect(distanceMeters(me, me)).toBe(0);
  });
});

describe('nearby landmarks', () => {
  const list = [L('a', 'Uzoq', 40.04, 65.667), L('b', 'Yaqin', 40.0301, 65.667), L('c', 'O‘rta', 40.0315, 65.667), L('d', 'Boshqa', 40.0325, 65.667)];
  it('nearest first, limited and cut at the radius', () => {
    expect(nearbyLandmarks(list, me, 800, 3).map(l => l.id)).toEqual(['b', 'c', 'd']);
    expect(nearbyLandmarks(list, me, 800, 2).map(l => l.id)).toEqual(['b', 'c']);
    expect(nearbyLandmarks(list, me, 100, 3).map(l => l.id)).toEqual(['b']);
    expect(nearbyLandmarks(list, me, 5, 3)).toEqual([]);
    expect(nearbyLandmarks([], me, 800, 3)).toEqual([]);
  });
  it('equal distances are ordered by name', () => {
    const same = [L('1', 'B', 40.031, 65.667), L('2', 'A', 40.031, 65.667)];
    expect(nearbyLandmarks(same, me, 500, 2).map(l => l.name)).toEqual(['A', 'B']);
  });
  it('rounds to 10 m, never 0', () => {
    expect(roundedMeters(137)).toBe(140);
    expect(roundedMeters(1)).toBe(10);
  });
});

describe('address text from the map pin', () => {
  const bozor = { id: 'b', name: 'Paxtachi bozori', kind: 'MARKET', lat: 40.0308, lng: 65.6591 };
  it('names the landmark itself when the pin is on it, "yaqinida" when near, nothing when far', () => {
    expect(addressHint([bozor], { lat: 40.0308, lng: 65.6591 })).toBe('Paxtachi bozori');
    expect(addressHint([bozor], { lat: 40.0328, lng: 65.6591 })).toBe('Paxtachi bozori yaqinida'); // ~220 m
    expect(addressHint([bozor], { lat: 40.06, lng: 65.6591 })).toBeNull();
    expect(addressHint([], { lat: 40.0308, lng: 65.6591 })).toBeNull();
  });
  it('fills an empty field and keeps replacing its own text, never the customer\'s words', () => {
    expect(autoAddress('', null, 'Bozor yaqinida')).toBe('Bozor yaqinida');
    expect(autoAddress('Bozor yaqinida', 'Bozor yaqinida', 'Maktab yaqinida')).toBe('Maktab yaqinida');
    expect(autoAddress('Bozor yaqinida, 5-uy', 'Bozor yaqinida', 'Maktab yaqinida')).toBeNull();
    expect(autoAddress('Navoiy 12', null, 'Maktab yaqinida')).toBeNull();
  });
  it('clears its own text when the new pin has no landmark near, and leaves an empty field alone', () => {
    expect(autoAddress('Bozor yaqinida', 'Bozor yaqinida', null)).toBe('');
    expect(autoAddress('', null, null)).toBeNull();
    expect(autoAddress('Bozor yaqinida', 'Bozor yaqinida', 'Bozor yaqinida')).toBeNull();
  });
});
