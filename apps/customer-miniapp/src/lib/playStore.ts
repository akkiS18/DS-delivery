import { useSyncExternalStore } from 'react';
import { isAndroidApp } from './platform';
import { insideTelegram, openOutside, telegramPlatform } from './telegram';

/**
 * "Get the app from Play Market" in the Mini App (owner request 2026-12-01). Android phones only: never on iOS, never on a computer, never in the
 * APK itself. The Mini App cannot know whether the app is already installed, so the offer is quiet: a thin strip on the home screen that can be
 * closed, a "1" on the profile tab until the Play Market page has been opened once, and a permanent row in the profile.
 */
export const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.dsdelivery.customer';

/** How long the home strip stays away after it was closed, and after the Play Market page was opened. */
export const CLOSED_DAYS = 7;
export const OPENED_DAYS = 30;
const DAY = 86_400_000;

/** Telegram names its client ('android', 'android_x', 'ios', 'tdesktop', 'macos', ...). Only its web versions say nothing about the phone: there the browser decides. */
export function isAndroidTelegram(platform: string | undefined, userAgent: string): boolean {
  if (platform === 'android' || platform === 'android_x') return true;
  return (platform === 'weba' || platform === 'webk' || platform === 'web') && /\bAndroid\b/i.test(userAgent);
}

export function offersAndroidApp(): boolean {
  if (isAndroidApp || !insideTelegram()) return false;
  return isAndroidTelegram(telegramPlatform(), typeof navigator === 'undefined' ? '' : navigator.userAgent);
}

export interface PlayState {
  /** The Play Market page was opened from here at least once. */
  opened: boolean;
  /** The strip is hidden until this time (ms). */
  hiddenUntil: number;
}
export const FRESH: PlayState = { opened: false, hiddenUntil: 0 };

export function parsePlayState(raw: string | null | undefined): PlayState {
  try {
    const x = JSON.parse(raw ?? '') as Partial<PlayState> | null;
    return { opened: x?.opened === true, hiddenUntil: typeof x?.hiddenUntil === 'number' && Number.isFinite(x.hiddenUntil) ? x.hiddenUntil : 0 };
  } catch { return FRESH; }
}
export const afterClose = (s: PlayState, now: number): PlayState => ({ ...s, hiddenUntil: now + CLOSED_DAYS * DAY });
export const afterOpen = (now: number): PlayState => ({ opened: true, hiddenUntil: now + OPENED_DAYS * DAY });
/** A time further away than the longest pause means the phone's clock was moved: show the strip again instead of hiding it for ever. */
export const stripVisible = (s: PlayState, now: number): boolean => now >= s.hiddenUntil || s.hiddenUntil - now > OPENED_DAYS * DAY;

const KEY = 'ds.playstore.v1';
const listeners = new Set<() => void>();
let state: PlayState | null = null;
const read = (): PlayState => {
  if (!state) { try { state = parsePlayState(window.localStorage.getItem(KEY)); } catch { state = FRESH; } }
  return state;
};
function write(next: PlayState): void {
  state = next;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage blocked: the choice lasts until the Mini App closes */ }
  listeners.forEach(fn => fn());
}
const subscribe = (cb: () => void): (() => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

export function usePlayOffer(): { offered: boolean; strip: boolean; unread: boolean } {
  const s = useSyncExternalStore(subscribe, read, () => FRESH);
  const offered = offersAndroidApp();
  return { offered, strip: offered && stripVisible(s, Date.now()), unread: offered && !s.opened };
}
export const closePlayStrip = (): void => write(afterClose(read(), Date.now()));
export function openPlayStore(): void {
  openOutside(PLAY_URL);
  write(afterOpen(Date.now()));
}
