import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locateBest, type Fix } from '../src/lib/locate';

const at = (accuracy: number, lat = 40.03) => ({ coords: { latitude: lat, longitude: 65.66, accuracy } }) as GeolocationPosition;
function phone() {
  const s = { watch: null as null | PositionCallback, watchErr: null as null | PositionErrorCallback, opts: null as null | PositionOptions, rough: null as null | PositionCallback, cleared: 0 };
  const geo = {
    watchPosition: (ok: PositionCallback, err: PositionErrorCallback, o: PositionOptions) => { s.watch = ok; s.watchErr = err; s.opts = o; return 7; },
    getCurrentPosition: (ok: PositionCallback) => { s.rough = ok; },
    clearWatch: () => { s.cleared++; },
  } as unknown as Geolocation;
  const got: Array<[number, boolean]> = []; const bad: string[] = [];
  const stop = locateBest({ onFix: (f: Fix, last) => got.push([f.accuracy, last]), onProblem: p => bad.push(p) }, geo);
  return { s, got, bad, stop };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('locateBest', () => {
  it('asks for the exact position and never takes an old one', () => {
    const { s } = phone();
    expect(s.opts).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 });
  });

  it('shows the rough answer at once, replaces it with a better one, ignores a worse one, and stops when exact', () => {
    const { s, got } = phone();
    s.rough!(at(120)); s.watch!(at(45)); s.watch!(at(90)); s.watch!(at(8));
    expect(got).toEqual([[120, false], [45, false], [8, true]]);
    s.watch!(at(3));
    expect(got).toHaveLength(3);
    expect(s.cleared).toBe(1);
  });

  it('indoors: after the time is up the best answer is final, with its doubt', () => {
    const { s, got } = phone();
    s.rough!(at(100)); vi.advanceTimersByTime(15_000);
    expect(got).toEqual([[100, false], [100, true]]);
  });

  it('no permission, or nothing at all', () => {
    const a = phone(); a.s.watchErr!({ code: 1 } as GeolocationPositionError);
    expect(a.bad).toEqual(['denied']);
    const b = phone(); vi.advanceTimersByTime(15_000);
    expect(b.bad).toEqual(['unavailable']);
  });

  it('the customer moved the map himself: later answers change nothing', () => {
    const { s, got, stop } = phone();
    s.rough!(at(100)); stop(); s.watch!(at(5)); vi.advanceTimersByTime(20_000);
    expect(got).toEqual([[100, false]]);
  });
});
