import { useSyncExternalStore } from 'react';
import { openPlayForUpdate, useAppUpdate } from './appUpdate';
import { offersAndroidApp, openPlayStore } from './playStore';
import type { AppConfig } from './types';

/**
 * The first slide of the home slider: a new version of the app is on Play Market (owner request 2026-12-25).
 *  - UPDATE: the APK is older than the newest version (/appversion). Stays until the app is updated.
 *  - INSTALL: the Mini App in Telegram on an Android phone. It cannot know whether the app is installed or how old it is, so the slide speaks to both;
 *    it goes away once Play Market was opened from it, and comes back when /appversion names a newer version.
 * Everybody else (iOS, computers, an up-to-date APK) never sees it.
 */
export type AppSlideKind = 'UPDATE' | 'INSTALL';

const KEY = 'ds.appSlide.v1';
const listeners = new Set<() => void>();
/** The newest version at the moment Play Market was opened from the slide; 0 = the server named none. */
let opened: number | null | undefined;
const read = (): number | null => {
  if (opened === undefined) {
    try { const raw = window.localStorage.getItem(KEY); const n = raw === null ? NaN : Number(raw); opened = Number.isFinite(n) ? n : null; } catch { opened = null; }
  }
  return opened;
};
const subscribe = (cb: () => void): (() => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

export function appSlideKind(updateNeeded: boolean, offered: boolean, openedAt: number | null, latest: number | null): AppSlideKind | null {
  if (updateNeeded) return 'UPDATE';
  return offered && (openedAt === null || (latest ?? 0) > openedAt) ? 'INSTALL' : null;
}

export function useAppSlide(config: AppConfig | null): { kind: AppSlideKind | null; open: () => void } {
  const { need, latest } = useAppUpdate(config);
  const openedAt = useSyncExternalStore(subscribe, read, () => null);
  const kind = appSlideKind(need !== 'NONE', offersAndroidApp(), openedAt, latest);
  return {
    kind,
    open: () => {
      if (kind === 'UPDATE') { openPlayForUpdate(); return; }
      openPlayStore();
      opened = latest ?? 0;
      try { window.localStorage.setItem(KEY, String(opened)); } catch { /* storage blocked: hidden until the Mini App closes */ }
      listeners.forEach(fn => fn());
    },
  };
}
