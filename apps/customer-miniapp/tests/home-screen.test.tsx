// @vitest-environment jsdom
/** "Add to the phone's home screen": who is offered it, and the real strip on an iPhone with a stubbed Telegram. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const DAY = 86_400_000;
type Tg = Record<string, unknown>;
const stub = (over: Tg = {}): { tg: Tg; events: Record<string, () => void> } => {
  const events: Record<string, () => void> = {};
  const tg: Tg = { initData: 'signed', platform: 'ios', isVersionAtLeast: (v: string) => v === '8.0', addToHomeScreen: vi.fn(),
    checkHomeScreenStatus: (cb: (s: string) => void) => cb('missed'), onEvent: (n: string, cb: () => void) => { events[n] = cb; }, offEvent: () => undefined, ...over };
  (window as unknown as { Telegram?: unknown }).Telegram = { WebApp: tg };
  return { tg, events };
};
/** A fresh module each time: the app asks Telegram once per launch. */
const load = async () => { vi.resetModules(); const { HomeScreenStrip } = await import('../src/components/HomeScreenStrip'); const lib = await import('../src/lib/homeScreen'); return { HomeScreenStrip, lib }; };
const LABEL = 'Telefon ekraniga qo‘shish';

describe('home screen offer', () => {
  beforeEach(() => { window.localStorage.clear(); });
  afterEach(() => { cleanup(); delete (window as unknown as { Telegram?: unknown }).Telegram; });

  it('phones only, and only while Telegram says it can still be added', async () => {
    const { lib } = await load();
    for (const p of ['ios', 'android', 'android_x']) { expect(lib.canOffer(p, 'missed')).toBe(true); expect(lib.canOffer(p, 'unknown')).toBe(true); }
    for (const s of ['added', 'unsupported', null] as const) expect(lib.canOffer('ios', s)).toBe(false);
    for (const p of ['tdesktop', 'macos', 'weba', undefined]) expect(lib.canOffer(p, 'missed')).toBe(false);
  });
  it('the pause: a month, junk means none, a moved clock does not hide it for ever', async () => {
    const { lib } = await load();
    expect(lib.homeStripVisible(1000 * DAY, 999 * DAY)).toBe(false);
    expect(lib.homeStripVisible(1000 * DAY, 1000 * DAY)).toBe(true);
    expect(lib.homeStripVisible(1000 * DAY, 900 * DAY)).toBe(true);
    for (const raw of [null, '', 'x', '-5', 'NaN']) expect(lib.parseHiddenUntil(raw)).toBe(0);
  });
  it('iPhone: the strip calls Telegram once and steps aside', async () => {
    const { tg } = stub();
    const { HomeScreenStrip } = await load();
    render(<HomeScreenStrip />);
    fireEvent.click(screen.getByText(LABEL));
    expect(tg.addToHomeScreen).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(LABEL)).toBeNull();
  });
  it('disappears when Telegram reports the icon was added', async () => {
    const { events } = stub();
    const { HomeScreenStrip } = await load();
    render(<HomeScreenStrip />);
    expect(screen.getByText(LABEL)).toBeTruthy();
    act(() => events.homeScreenAdded!());
    expect(screen.queryByText(LABEL)).toBeNull();
  });
  it('Android keeps its Play Market strip instead; an old Telegram is never asked', async () => {
    stub({ platform: 'android' });
    let m = await load();
    render(<m.HomeScreenStrip />);
    expect(screen.queryByText(LABEL)).toBeNull();
    cleanup();
    const check = vi.fn();
    stub({ isVersionAtLeast: () => false, checkHomeScreenStatus: check });
    m = await load();
    render(<m.HomeScreenStrip />);
    expect(check).not.toHaveBeenCalled();
    expect(screen.queryByText(LABEL)).toBeNull();
  });
});
