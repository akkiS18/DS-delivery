import { useEffect, useSyncExternalStore } from 'react';
import { offersAndroidApp } from './playStore';
import { isAndroidApp } from './platform';
import { addToHomeScreen, homeScreenStatus, onHomeScreenAdded, telegramPlatform, type HomeScreenStatus } from './telegram';

/**
 * "Put the Mini App on the phone's home screen" (owner request 2026-12-12, Telegram Bot API 8.0). Telegram itself shows the confirmation and makes
 * the icon. Offered as a row in the profile on every phone that can do it, and as a thin strip on the home screen only where there is no
 * Play Market strip (iPhones): an Android customer is asked one thing at a time. Gone once Telegram says the icon is there.
 */
const DAY = 86_400_000;
export const HIDDEN_DAYS = 30;
const KEY = 'ds.homescreen.v1';

const PHONES = ['android', 'android_x', 'ios'];
export const canOffer = (platform: string | undefined, status: HomeScreenStatus | null): boolean =>
  PHONES.includes(platform ?? '') && (status === 'missed' || status === 'unknown');
/** A time further away than the longest pause means the phone's clock was moved: show the strip again instead of hiding it for ever. */
export const homeStripVisible = (hiddenUntil: number, now: number): boolean => now >= hiddenUntil || hiddenUntil - now > HIDDEN_DAYS * DAY;
export const parseHiddenUntil = (raw: string | null | undefined): number => { const n = Number(raw); return Number.isFinite(n) && n > 0 ? n : 0; };

interface State { status: HomeScreenStatus | null; hiddenUntil: number }
const EMPTY: State = { status: null, hiddenUntil: 0 };
const listeners = new Set<() => void>();
let state: State | null = null;
const read = (): State => {
  if (!state) { let raw: string | null = null; try { raw = window.localStorage.getItem(KEY); } catch { /* storage blocked */ } state = { status: null, hiddenUntil: parseHiddenUntil(raw) }; }
  return state;
};
const write = (next: Partial<State>): void => { state = { ...read(), ...next }; listeners.forEach(fn => fn()); };
const subscribe = (cb: () => void): (() => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

/** Telegram is asked once per launch; the answer arrives later (or never, on an old client: then nothing is offered). */
let asked = false;
function askOnce(): void {
  if (asked || isAndroidApp) return;
  asked = true;
  onHomeScreenAdded(() => write({ status: 'added' }));
  homeScreenStatus(status => write({ status }));
}

export function useHomeScreenOffer(): { offered: boolean; strip: boolean } {
  const s = useSyncExternalStore(subscribe, read, () => EMPTY);
  useEffect(askOnce, []);
  const offered = !isAndroidApp && canOffer(telegramPlatform(), s.status);
  return { offered, strip: offered && !offersAndroidApp() && homeStripVisible(s.hiddenUntil, Date.now()) };
}

export function hideHomeStrip(): void {
  const hiddenUntil = Date.now() + HIDDEN_DAYS * DAY;
  try { window.localStorage.setItem(KEY, String(hiddenUntil)); } catch { /* storage blocked: hidden until the Mini App closes */ }
  write({ hiddenUntil });
}
/** Telegram's own question follows; some phones never report the result, so the strip steps aside either way and the profile row stays. */
export function putOnHomeScreen(): void {
  addToHomeScreen();
  hideHomeStrip();
}
