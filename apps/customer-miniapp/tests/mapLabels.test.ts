import { describe, expect, it } from 'vitest';
import { setLang } from '../src/i18n';
import { filterLandmarks, landmarkMeta } from '../src/lib/landmarkKinds';
import type { Landmark } from '../src/lib/landmarks';
import { computeLabelLayout, rectsOverlap, type Rect } from '../src/lib/mapLabels';

const VP = { width: 390, height: 420 };
const iconBox = (x: number, y: number): Rect => ({ left: x - 14, top: y - 14, right: x + 14, bottom: y + 14 });
const labelBox = (p: { left: number; top: number; width: number; height: number }): Rect => ({
  left: p.left,
  top: p.top,
  right: p.left + p.width,
  bottom: p.top + p.height,
});

describe('computeLabelLayout', () => {
  it('switches cleanly between hidden, dot, and label modes by zoom', () => {
    const items = [{ id: '1', x: 180, y: 200, text: 'Markaziy bozor', priority: 0 }];
    expect(computeLabelLayout(items, 13.5, VP)).toEqual({ mode: 'hidden', placed: [] });
    expect(computeLabelLayout(items, 14.5, VP)).toEqual({ mode: 'dot', placed: [] });
    const full = computeLabelLayout(items, 16, VP);
    expect(full.mode).toBe('label');
    expect(full.placed).toHaveLength(1);
  });

  it('places all 3 screenshot cluster labels (Poliklinika, Tengsiz Food, Agrobank) without hiding or overlapping any label or icon', () => {
    const cluster = [
      { id: 'pol', x: 165, y: 170, text: 'Poliklinika', priority: 10 },
      { id: 'ten', x: 192, y: 185, text: 'Tengsiz Food', priority: 5 },
      { id: 'agr', x: 174, y: 208, text: 'Agrobank', priority: 15 },
    ];
    const layout = computeLabelLayout(cluster, 16.5, VP);
    expect(layout.mode).toBe('label');
    expect(layout.placed).toHaveLength(3);

    for (let i = 0; i < layout.placed.length; i++) {
      const a = labelBox(layout.placed[i]!);
      for (const c of cluster) {
        expect(rectsOverlap(a, iconBox(c.x, c.y)), `label ${layout.placed[i]!.id} overlaps icon ${c.id}`).toBe(false);
      }
      for (let j = i + 1; j < layout.placed.length; j++) {
        const b = labelBox(layout.placed[j]!);
        expect(rectsOverlap(a, b), `labels ${layout.placed[i]!.id} and ${layout.placed[j]!.id} overlap`).toBe(false);
      }
    }
  });

  it('fans out a dense 4-shop cluster with zero label-label or label-icon collisions', () => {
    const dense = [
      { id: 'asl', x: 180, y: 190, text: 'ASL MARKET', priority: 1 },
      { id: 'el', x: 195, y: 196, text: 'ELEKTROMARKET', priority: 2 },
      { id: 'sm', x: 174, y: 204, text: "SMART do'kon", priority: 3 },
      { id: 'sn', x: 188, y: 214, text: 'Santexnika', priority: 4 },
    ];
    const layout = computeLabelLayout(dense, 17, VP);
    expect(layout.placed).toHaveLength(4);

    for (let i = 0; i < layout.placed.length; i++) {
      const p = layout.placed[i]!;
      const a = labelBox(p);
      for (const c of dense) {
        expect(rectsOverlap(a, iconBox(c.x, c.y))).toBe(false);
      }
      for (let j = i + 1; j < layout.placed.length; j++) {
        expect(rectsOverlap(a, labelBox(layout.placed[j]!))).toBe(false);
      }
      if (p.nudged) {
        expect(p.anchorX).toBeGreaterThanOrEqual(p.left);
        expect(p.anchorX).toBeLessThanOrEqual(p.left + p.width);
      }
    }
  });
});

describe('landmarkKinds and filterLandmarks', () => {
  const sample: Landmark[] = [
    { id: '1', name: 'Paxtachi Dehqon Bozori', kind: 'MARKET', lat: 40.0309, lng: 65.6592 },
    { id: '2', name: 'Poliklinika', kind: 'HOSPITAL', lat: 40.0267, lng: 65.6668 },
    { id: '3', name: '22-Maktab', kind: 'SCHOOL', lat: 40.0332, lng: 65.6718 },
    { id: '4', name: 'Sifat Food', kind: 'CAFE', lat: 40.0288, lng: 65.6587 },
  ];

  it('provides distinct metadata for new categories and falls back to OTHER', () => {
    expect(landmarkMeta('SPORT').labelKey).toBe('Sport / Stadion');
    expect(landmarkMeta('VILLAGE').labelKey).toBe('Mahalla / Qishloq');
    expect(landmarkMeta('UNKNOWN_KIND').labelKey).toBe('Boshqa');
  });

  it('searches by name or translated category label, nearest first', () => {
    setLang('uz');
    const center = { lat: 40.0288, lng: 65.6587 };
    expect(filterLandmarks(sample, 'bozor', center).map(l => l.id)).toEqual(['1']);
    expect(filterLandmarks(sample, 'shifoxona', center).map(l => l.id)).toEqual(['2']);
    expect(filterLandmarks(sample, '', center, 2).map(l => l.id)).toEqual(['4', '1']);
  });
});
