import { describe, expect, it } from 'vitest';
import { Glider, headingBetween, metersBetween, nearestAngle } from '../src/lib/glide';

const A = { lat: 40.03, lng: 65.66 };
const north = (m: number) => ({ lat: A.lat + m / 111_195, lng: A.lng });

describe('courier glide', () => {
  it('drives from one point to the next for as long as the points are apart', () => {
    const g = new Glider(A, 0, 700, 4000);
    g.push(north(20), null, 2000);
    expect(metersBetween(A, g.position(2000))).toBeCloseTo(0, 3);
    expect(metersBetween(A, g.position(3000))).toBeCloseTo(10, 1);
    expect(metersBetween(A, g.position(4000))).toBeCloseTo(20, 1);
    expect(g.done(3000)).toBe(false);
    expect(g.done(4000)).toBe(true);
  });

  it('a new point in the middle of a move continues from where the courier is drawn, without a jump', () => {
    const g = new Glider(A, 0, 700, 4000);
    g.push(north(20), null, 2000);
    const mid = g.position(3000);
    g.push(north(40), null, 3000);
    expect(metersBetween(mid, g.position(3000))).toBeCloseTo(0, 3);
  });

  it('GPS noise of a standing phone does not move it, a very long way is not drawn as a drive', () => {
    const g = new Glider(A, 0, 700, 4000);
    g.push(north(2), null, 1000);
    expect(metersBetween(A, g.position(5000))).toBe(0);
    g.push(north(900), null, 6000);
    expect(metersBetween(A, g.position(6000))).toBeCloseTo(900, 0);
  });

  it('turns the short way and keeps the last direction when the phone gives none', () => {
    expect(nearestAngle(350, 10)).toBe(370);
    expect(nearestAngle(10, 350)).toBe(-10);
    const g = new Glider(A, 0, 700, 4000, 350);
    g.push(A, null, 1000);
    expect(g.angle(9000)).toBe(350);
    g.push(A, 10, 10_000);
    expect(g.angle(20_000)).toBe(370);
  });

  it('direction is unknown at first, then comes from the move', () => {
    const g = new Glider(A, 0, 700, 4000);
    expect(g.angle(0)).toBeNull();
    g.push({ lat: A.lat, lng: A.lng + 0.0003 }, null, 1000);
    expect(g.angle(5000)).toBeCloseTo(90, 0);
    expect(headingBetween(A, north(-10))).toBeCloseTo(180, 5);
  });
});
