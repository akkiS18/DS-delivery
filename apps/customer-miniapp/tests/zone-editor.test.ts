import { describe, expect, it } from 'vitest';
import { History, insertAfter, parseInput, pointStatus, shapeStatus, snapTo, type EditorZone } from '../src/zone-editor/editor';
import type { LatLng } from '../src/zone-editor/geo';

// DS Kuryer K1 zone editor: the pure parts. Rounded like the editor sends them, so side-by-side zones share exact border numbers.
const r6 = (n: number): number => Number(n.toFixed(6));
const square = (lat: number, lng: number, d: number): LatLng[] => [[lat, lng], [lat, r6(lng + d)], [r6(lat + d), r6(lng + d)], [r6(lat + d), lng]];
const zone = (id: string, polygon: LatLng[], isActive = true): EditorZone => ({ id, name: id.toUpperCase(), isActive, polygon });

describe('zone editor', () => {
  it('reads the app data and drops malformed entries instead of half drawing them', () => {
    const r = parseInput({
      mode: 'zone', editZoneId: 'a',
      zones: [{ id: 'a', name: 'A', isActive: true, polygon: square(40, 65, 0.01) }, { id: 'b', name: 'B', polygon: [[40, 'x']] }, { name: 'no id', polygon: [] }],
      restaurants: [{ id: 'r', name: 'R', lat: 40.01, lng: 65.01 }, { id: 's', name: 'S', lat: null, lng: null }, { id: '', name: 'bad' }],
    });
    expect(r?.zones.map(z => z.id)).toEqual(['a']);
    expect(r?.restaurants).toEqual([{ id: 'r', name: 'R', lat: 40.01, lng: 65.01 }, { id: 's', name: 'S', lat: null, lng: null }]);
    expect(r?.editZoneId).toBe('a');
    expect(parseInput({ mode: 'zone', zones: [], restaurants: [], editZoneId: 'missing' })?.editZoneId).toBeNull();
    expect(parseInput({ mode: 'delete' })).toBeNull();
    expect(parseInput(null)).toBeNull();
  });

  it('snaps to the nearest neighbour corner inside the radius, otherwise not at all', () => {
    const a: LatLng = [40.1, 65.1], b: LatLng = [40.2, 65.2];
    const cands = [{ at: { x: 100, y: 100 }, point: a }, { at: { x: 110, y: 100 }, point: b }];
    expect(snapTo({ x: 108, y: 101 }, cands)).toBe(b);
    expect(snapTo({ x: 101, y: 100 }, cands)).toBe(a);
    expect(snapTo({ x: 200, y: 200 }, cands)).toBeNull();
  });

  it('a zone drawn on the neighbour’s exact corners can be saved; one that cuts into it cannot', () => {
    const left = zone('left', square(40, 65.6, 0.01));
    const touching = square(40, 65.61, 0.01); // shares the border numbers exactly
    expect(shapeStatus(touching, [left]).canSave).toBe(true);
    const cutting: LatLng[] = [[40, 65.605], [40, 65.62], [40.01, 65.62], [40.01, 65.605]];
    const s = shapeStatus(cutting, [left]);
    expect(s.canSave).toBe(false);
    expect(s.overlapZoneId).toBe('left');
    expect(s.text).toContain('LEFT');
    // an inactive neighbour does not block (the server checks only active zones too)
    expect(shapeStatus(cutting, [zone('left', square(40, 65.6, 0.01), false)]).canSave).toBe(true);
  });

  it('explains a shape the server would refuse', () => {
    expect(shapeStatus([[40, 65], [40, 65.01]], []).canSave).toBe(false);
    const eight: LatLng[] = [[40, 65], [40.01, 65.01], [40.01, 65], [40, 65.01]];
    expect(shapeStatus(eight, []).text).toMatch(/kesişib/);
    expect(shapeStatus([[40, 65], [40, 65], [40.01, 65.01]], []).text).toMatch(/bir joyda/);
  });

  it('tells which zone a restaurant point is in', () => {
    const zs = [zone('a', square(40, 65, 0.01))];
    expect(pointStatus([40.005, 65.005], zs).tone).toBe('ok');
    expect(pointStatus([41, 66], zs).tone).toBe('warn');
    expect(pointStatus([41, 66], zs).canSave).toBe(true);
  });

  it('inserts after the selected corner and undoes one step at a time', () => {
    const h = new History([[1, 1], [2, 2]]);
    const r = insertAfter(h.points, 0, [9, 9]);
    expect(r).toEqual({ points: [[1, 1], [9, 9], [2, 2]], index: 1 });
    expect(insertAfter(h.points, null, [9, 9]).index).toBe(2);
    h.set(r.points);
    h.set([]);
    h.undo();
    expect(h.points).toEqual([[1, 1], [9, 9], [2, 2]]);
    h.undo();
    expect(h.points).toEqual([[1, 1], [2, 2]]);
    expect(h.canUndo).toBe(false);
  });
});
