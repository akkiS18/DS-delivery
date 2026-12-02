import { describe, expect, it } from 'vitest';
import { HIDE_DAYS, parseHidden, stripHidden, updateNeed } from '../src/lib/appUpdate';

const DAY = 86_400_000;

describe('updateNeed', () => {
  it('compares the installed versionCode with the Play numbers', () => {
    expect(updateNeed(26, 27, null)).toBe('OPTIONAL');
    expect(updateNeed(27, 27, null)).toBe('NONE');
    expect(updateNeed(28, 27, null)).toBe('NONE'); // a newer test build
    expect(updateNeed(24, 27, 25)).toBe('REQUIRED');
    expect(updateNeed(25, 27, 25)).toBe('OPTIONAL');
    expect(updateNeed(27, 27, 25)).toBe('NONE');
  });
  it('says nothing without its own version or the server numbers (Mini App, older server, not set yet)', () => {
    expect(updateNeed(null, 27, 25)).toBe('NONE');
    expect(updateNeed(26, null, null)).toBe('NONE');
    expect(updateNeed(26, undefined, undefined)).toBe('NONE');
    expect(updateNeed(Number.NaN, 27, 25)).toBe('NONE');
  });
});

describe('closing the strip', () => {
  const now = 1_000 * DAY;
  it('hides it for a few days for that version only', () => {
    const h = { latest: 27, until: now + HIDE_DAYS * DAY };
    expect(stripHidden(h, 27, now)).toBe(true);
    expect(stripHidden(h, 27, now + HIDE_DAYS * DAY)).toBe(false);
    expect(stripHidden(h, 28, now)).toBe(false); // a newer version shows again at once
    expect(stripHidden(null, 27, now)).toBe(false);
  });
  it('ignores a pause longer than possible (clock moved) and broken storage', () => {
    expect(stripHidden({ latest: 27, until: now + 30 * DAY }, 27, now)).toBe(false);
    expect(parseHidden('nonsense')).toBeNull();
    expect(parseHidden(null)).toBeNull();
    expect(parseHidden('{"latest":27,"until":5}')).toEqual({ latest: 27, until: 5 });
  });
});
