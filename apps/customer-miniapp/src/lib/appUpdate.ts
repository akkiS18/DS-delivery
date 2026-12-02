import { useEffect, useState, useSyncExternalStore } from 'react';
import { App as CapApp } from '@capacitor/app';
import { isAndroidApp } from './platform';
import { PLAY_URL } from './playStore';
import type { AppConfig } from './types';

/**
 * "A new version is out" in the APK (owner request 2026-12-02). The server says which versionCode is the newest on Play and which is the oldest
 * still allowed (/appversion, GET /config); the app compares its own versionCode:
 *  - OPTIONAL: older than the newest -> a strip on the home screen ("Yangi versiya bor"); the cross hides it for HIDE_DAYS (per version);
 *  - REQUIRED: older than the allowed minimum -> a full screen with only "Yangilash".
 * Never in the Telegram Mini App (it is always the newest), never before both numbers are known.
 */
export type UpdateNeed = 'NONE' | 'OPTIONAL' | 'REQUIRED';
export const HIDE_DAYS = 3;
const DAY = 86_400_000;

export function updateNeed(current: number | null, latest: number | null | undefined, min: number | null | undefined): UpdateNeed {
  if (current === null || !Number.isFinite(current) || current <= 0) return 'NONE';
  if (typeof min === 'number' && current < min) return 'REQUIRED';
  if (typeof latest === 'number' && current < latest) return 'OPTIONAL';
  return 'NONE';
}

/** What the strip's cross remembers: which newest version was put away, and until when. A newer version shows the strip again at once. */
export interface StripHidden { latest: number; until: number }
export function parseHidden(raw: string | null | undefined): StripHidden | null {
  try {
    const x = JSON.parse(raw ?? '') as Partial<StripHidden> | null;
    return typeof x?.latest === 'number' && typeof x.until === 'number' && Number.isFinite(x.until) ? { latest: x.latest, until: x.until } : null;
  } catch { return null; }
}
/** A time further away than the pause itself means the phone's clock was moved: show the strip again. */
export const stripHidden = (h: StripHidden | null, latest: number | null | undefined, now: number): boolean =>
  !!h && h.latest === latest && now < h.until && h.until - now <= HIDE_DAYS * DAY;

const KEY = 'ds.appUpdate.v1';
const listeners = new Set<() => void>();
let hidden: StripHidden | null | undefined;
const readHidden = (): StripHidden | null => {
  if (hidden === undefined) { try { hidden = parseHidden(window.localStorage.getItem(KEY)); } catch { hidden = null; } }
  return hidden;
};
const subscribe = (cb: () => void): (() => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
export function hideUpdateStrip(latest: number): void {
  hidden = { latest, until: Date.now() + HIDE_DAYS * DAY };
  try { window.localStorage.setItem(KEY, JSON.stringify(hidden)); } catch { /* storage blocked: hidden until the app closes */ }
  listeners.forEach(fn => fn());
}

/** The installed app's versionCode (Capacitor reports it as a string), read once. */
let ownCode: Promise<number | null> | null = null;
function installedVersionCode(): Promise<number | null> {
  if (!isAndroidApp) return Promise.resolve(null);
  try {
    ownCode ??= CapApp.getInfo().then(i => { const n = Number.parseInt(i.build, 10); return Number.isFinite(n) ? n : null; }, () => null);
  } catch { ownCode = Promise.resolve(null); }
  return ownCode;
}

export function useAppUpdate(config: AppConfig | null): { need: UpdateNeed; strip: boolean; latest: number | null } {
  const [current, setCurrent] = useState<number | null>(null);
  useEffect(() => { let live = true; void installedVersionCode().then(c => { if (live) setCurrent(c); }); return () => { live = false; }; }, []);
  const h = useSyncExternalStore(subscribe, readHidden, () => null);
  const latest = config?.androidApp?.latestVersionCode ?? null;
  const need = updateNeed(current, latest, config?.androidApp?.minVersionCode);
  return { need, strip: need === 'OPTIONAL' && !stripHidden(h, latest, Date.now()), latest };
}

/** Play Market's page of the app: the link goes through Android, which opens the Play Market app itself. */
export function openPlayForUpdate(): void {
  window.location.assign(PLAY_URL);
}
