import { describe, expect, it } from 'vitest';
import { LIVE_KEEP_MS, LiveSpots } from '../src/lib/liveSpots';

describe('live courier', () => {
  it('a slower list does not pull the courier back; a silent line gives way to it', () => {
    const s = new LiveSpots();
    const listed = { lat: 40, lng: 65 };
    expect(s.pick('a', listed, 0)).toBe(listed);
    expect(s.hear('a', 40.1, 65.1, 1_000)).toBe(true);
    expect(s.hear('a', 'x', 65, 1_500)).toBe(false);
    expect(s.pick('a', listed, 5_000)).toEqual({ lat: 40.1, lng: 65.1 });
    expect(s.pick('b', listed, 5_000)).toBe(listed);
    expect(s.pick('a', listed, 1_000 + LIVE_KEEP_MS)).toBe(listed);
  });
});
