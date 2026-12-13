import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeLabelLayout, nameStaysNear, NAME_MAX_PX } from '../src/lib/mapLabels';

/**
 * Every element given to `new maplibregl.Marker({ element })`. MapLibre places them with `position: absolute`; a `position` of our own (it was
 * `relative`) puts them back into the page flow, and each marker then stands lower than its real point by the height of the ones before it.
 */
const PAGES: Array<[string, string[]]> = [
  ['src/styles.css', ['map-user-dot', 'lm-ico', 'courier-map-pin', 'rest', 'cust', 'courier']],
  ['src/courier-route/courier-route.css', ['cr-puck', 'cr-pin', 'cr-eta-bubble', 'restaurant', 'customer']],
  ['src/courier-map/courier-map.css', ['cm', 'zlabel']],
  ['src/zone-editor/zone-editor.css', ['zlabel', 'rest', 'vx', 'pin']],
];

describe('map markers stay on their point', () => {
  it.each(PAGES)('%s sets no position on a marker element', (file, classes) => {
    const css = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const bad: string[] = [];
    for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/(^|[;\s])position\s*:/.test(body!)) continue;
      for (const sel of selectors!.split(',')) {
        const last = sel.trim().split(/[\s>+~]+/).pop()!;
        if (last.includes('::')) continue;
        if (classes.some(c => last.split(':')[0]!.split('.').includes(c))) bad.push(sel.trim());
      }
    }
    expect(bad).toEqual([]);
  });

  it('the courier map: a name with no room beside its place is not shown', () => {
    const crowd = Array.from({ length: 14 }, (_, i) => ({ id: `${i}`, x: 180 + (i % 4) * 6, y: 200 + Math.floor(i / 4) * 6, text: 'Juda uzun nomli joy', priority: i }));
    const { placed } = computeLabelLayout(crowd, 17, { width: 390, height: 420 });
    expect(placed.every((p, i) => p.x === crowd[Number(p.id)]!.x && p.y === crowd[Number(p.id)]!.y && i >= 0)).toBe(true); // the point itself never moves
    const shown = placed.filter(nameStaysNear);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(placed.length);
    for (const p of shown) expect(Math.hypot(p.anchorX - p.x, p.anchorY - p.y)).toBeLessThanOrEqual(NAME_MAX_PX);
  });
});
