import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUBBLE_R, bubbleAt, countPrice, dishBox, releaseTarget, slideFrame, springStep } from '../src/lib/bubble';

const W = 358, H = 332;
const rest = dishBox(W, H, false);
const at = (i: number, pos: number, n = 6) => slideFrame(i, n, pos, W, H, rest);

describe('bubble slider motion', () => {
  it('at rest shows the slide whole and the next one in the bubble', () => {
    expect(at(0, 0).radius).toBeGreaterThan(Math.hypot(W, H));
    expect(at(0, 0)).toMatchObject({ text: 1, scale: 1, price: 1 });
    expect(at(1, 0)).toMatchObject({ radius: BUBBLE_R, text: 0, ...bubbleAt(W, H) });
    expect(at(2, 0).radius).toBe(0);
    expect(at(3, 0).visible).toBe(false);
  });
  it('arrives without a jump: the end of one step is the start of the next, also backwards and round the corner', () => {
    for (const k of [0, 3, 5, -1]) {
      for (const i of [0, 1, 2, 3, 4, 5]) {
        const a = at(i, k + 1 - 1e-5), b = at(i, k + 1);
        if (!a.visible || !b.visible) continue;
        // The slide that leaves is under the open one by then.
        if (b.z >= 1 && ((i - k) % 6 + 6) % 6 === 0) continue;
        expect(Math.abs(a.x - b.x) + Math.abs(a.y - b.y), `slide ${i} at ${k + 1}`).toBeLessThan(0.5);
        expect(Math.abs(a.radius - b.radius)).toBeLessThan(1);
        expect(Math.abs(a.text - b.text)).toBeLessThan(0.01);
      }
    }
  });
  it('the open slide always covers the whole card', () => {
    const b = bubbleAt(W, H);
    expect(at(1, 0.99999).radius).toBeGreaterThanOrEqual(Math.hypot(b.x, b.y));
  });
  it('a flick moves one slide, a small pull comes back, never two at once', () => {
    expect(releaseTarget(0, 0.05, -0.6)).toBe(1);
    expect(releaseTarget(0, 0.05, 0.6)).toBe(-1);
    expect(releaseTarget(2, 2.3, 0)).toBe(2);
    expect(releaseTarget(2, 2.7, 0)).toBe(3);
    expect(releaseTarget(2, 3.9, -2)).toBe(3);
  });
  it('the spring settles on its slide within about a second', () => {
    let s = { pos: 0, v: 0 };
    for (let i = 0; i < 90; i++) s = springStep(s.pos, s.v, 1, 1 / 60);
    expect(Math.abs(s.pos - 1)).toBeLessThan(0.001);
  });
  it('ends on the exact price', () => {
    expect(countPrice(36_990, 23_990, 0)).toBe(36_990);
    expect(countPrice(36_990, 23_990, 1)).toBe(23_990);
    expect(countPrice(null, 130_000, 0.2)).toBe(130_000);
  });
});

describe('slide colours', () => {
  const css = readFileSync(join(__dirname, '..', 'src', 'styles.css'), 'utf8');
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
  const server = readFileSync(join(__dirname, '..', '..', '..', 'src', 'modules', 'promotions', 'scene.ts'), 'utf8');
  const tones = [.../BANNER_TONES = \[([^\]]+)\]/.exec(server)![1]!.matchAll(/'(\w+)'/g)].map(m => m[1]!.toLowerCase());
  it('every colour the server allows exists here and is readable', () => {
    expect(tones.length).toBeGreaterThan(5);
    for (const tone of tones) {
      const m = new RegExp(`\\.tone-${tone} \\{ --bb: (#\\w{6}); --bi: (#\\w{6}); --bp: (#\\w{6}); \\}`).exec(css);
      expect(m, tone).toBeTruthy();
      expect(contrast(m![1]!, m![2]!), `${tone} text`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(m![1]!, m![3]!), `${tone} price`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
