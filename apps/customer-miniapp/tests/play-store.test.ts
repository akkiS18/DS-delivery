import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterClose, afterOpen, FRESH, isAndroidTelegram, parsePlayState, PLAY_URL, stripVisible } from '../src/lib/playStore';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; SM-A556E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const DAY = 86_400_000;

describe('who is offered the Play Market app', () => {
  it('Telegram on Android phones', () => {
    for (const p of ['android', 'android_x', 'weba', 'webk']) expect(isAndroidTelegram(p, ANDROID)).toBe(true);
  });
  it('never iOS, whatever the browser string says', () => {
    expect(isAndroidTelegram('ios', IPHONE)).toBe(false);
    expect(isAndroidTelegram('ios', ANDROID)).toBe(false);
    expect(isAndroidTelegram('weba', IPHONE)).toBe(false);
  });
  it('never computers or an unknown client', () => {
    for (const p of ['tdesktop', 'macos', 'unigram', 'unknown', undefined]) expect(isAndroidTelegram(p, ANDROID)).toBe(false);
    expect(isAndroidTelegram('webk', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0')).toBe(false);
  });
  it('points at our own listing', () => {
    expect(PLAY_URL).toBe('https://play.google.com/store/apps/details?id=com.dsdelivery.customer');
    expect(readFileSync(join(__dirname, '..', 'android', 'app', 'build.gradle'), 'utf8')).toContain('com.dsdelivery.customer');
  });
});

describe('the strip and the badge', () => {
  const now = Date.parse('2026-12-01T10:00:00Z');
  it('closing hides the strip for a week and keeps the badge', () => {
    const s = afterClose(FRESH, now);
    expect(s.opened).toBe(false);
    expect(stripVisible(s, now)).toBe(false);
    expect(stripVisible(s, now + 7 * DAY - 1)).toBe(false);
    expect(stripVisible(s, now + 7 * DAY)).toBe(true);
  });
  it('opening Play Market clears the badge and hides the strip for a month', () => {
    const s = afterOpen(now);
    expect(s.opened).toBe(true);
    expect(stripVisible(s, now + 29 * DAY)).toBe(false);
    expect(stripVisible(s, now + 30 * DAY)).toBe(true);
    expect(afterClose(s, now + 31 * DAY).opened).toBe(true);
  });
  it('a clock moved back does not hide it for ever', () => {
    expect(stripVisible(afterOpen(now), now - 400 * DAY)).toBe(true);
  });
  it('unreadable storage means a fresh start', () => {
    for (const raw of [null, undefined, '', 'x', 'null', '[]', '{"opened":"yes","hiddenUntil":"soon"}']) expect(parsePlayState(raw)).toEqual(FRESH);
    expect(parsePlayState('{"opened":true,"hiddenUntil":5}')).toEqual({ opened: true, hiddenUntil: 5 });
  });
});

describe('inside the running Mini App', () => {
  const openLink = vi.fn();
  const load = async (platform: string, userAgent: string, initData = 'signed') => {
    vi.resetModules();
    vi.stubGlobal('navigator', { userAgent, languages: ['uz'], language: 'uz' });
    vi.stubGlobal('window', { Telegram: { WebApp: { initData, platform, openLink } }, localStorage: { getItem: () => null, setItem: () => { throw new Error('blocked'); } }, open: vi.fn() });
    return import('../src/lib/playStore');
  };
  beforeEach(() => { openLink.mockReset(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  it('is offered on Android, not on iOS and not outside Telegram', async () => {
    expect((await load('android', ANDROID)).offersAndroidApp()).toBe(true);
    expect((await load('ios', IPHONE)).offersAndroidApp()).toBe(false);
    expect((await load('android', ANDROID, '')).offersAndroidApp()).toBe(false);
  });
  it('opens the listing through Telegram, even when storage is blocked', async () => {
    (await load('android', ANDROID)).openPlayStore();
    expect(openLink).toHaveBeenCalledWith(PLAY_URL, { try_browser: 'chrome' });
  });
});
