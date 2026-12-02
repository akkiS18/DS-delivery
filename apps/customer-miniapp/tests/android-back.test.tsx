// @vitest-environment jsdom
/**
 * Back with a dish's card open (owner report 2026-12-02) must close the card and stay in the category, not leave for the category list:
 * the Android back button in the APK, and Telegram's own back arrow in the Mini App. Renders the real App with the API mocked.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const back: { fn: (() => void) | null } = { fn: null };
vi.mock('@capacitor/app', () => ({ App: { addListener: (_e: string, fn: () => void) => { back.fn = fn; return Promise.resolve({ remove: () => undefined }); }, exitApp: vi.fn(), getInfo: async () => ({ build: '27' }) } }));
vi.mock('@capacitor/browser', () => ({ Browser: { open: vi.fn() } }));
const flags = { android: true };
vi.mock('../src/lib/platform', async orig => {
  const real = await orig<typeof import('../src/lib/platform')>();
  return { ...real, get isAndroidApp() { return flags.android; } };
});

const menu = {
  restaurant: { id: 'r1', name: 'Sinov oshxona', isOpen: true, imageUrl: null, rating: null, closedReason: null, opensNext: null, reservation: null },
  categories: [{ id: 'c1', name: 'Osh', imageUrl: null }, { id: 'c2', name: 'Salatlar', imageUrl: null }],
  products: [
    { id: 'p1', name: 'To‘y oshi', priceSom: 30000, categoryId: 'c1', isAvailable: true, imageUrl: null, description: 'Bayram oshi' },
    { id: 'p2', name: 'Achchiq-chuchuk', priceSom: 12000, categoryId: 'c2', isAvailable: true, imageUrl: null, description: null },
  ],
};
vi.mock('../src/lib/api', async orig => {
  const real = await orig<typeof import('../src/lib/api')>();
  const pending = () => new Promise(() => undefined);
  const api = new Proxy({} as Record<string, unknown>, {
    get: (_t, k: string) => {
      if (k === 'config') return async () => ({});
      if (k === 'me') return async () => ({ id: 'u1', name: null, phone: null });
      if (k === 'menu') return async () => menu;
      return pending;
    },
  });
  return { ...real, api };
});

import { App } from '../src/App';
import { initTelegram } from '../src/lib/telegram';
import { AppProvider } from '../src/state';

const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });

async function openDish(): Promise<void> {
  render(<AppProvider><App /></AppProvider>);
  await flush(); await flush();
  fireEvent.click(await screen.findByText('Bayram oshi'));
  await flush();
  expect(screen.getByRole('dialog')).toBeTruthy();
}

describe('back with a dish card open', () => {
  beforeEach(() => { window.location.hash = '#/menu/r1/c1'; window.scrollTo = () => undefined; });
  afterEach(() => { cleanup(); delete (window as { Telegram?: unknown }).Telegram; });

  it('APK: the Android back button closes the card and stays in the category', async () => {
    flags.android = true;
    initTelegram();
    await openDish();
    expect(back.fn).toBeTruthy();
    await act(async () => { back.fn!(); });
    await flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.location.hash).toBe('#/menu/r1/c1');
  });

  it('Mini App: the Telegram back arrow closes the card and stays in the category, then goes to the category list', async () => {
    flags.android = false;
    const clicks: Array<() => void> = [];
    let shown = false;
    const BackButton = { show: () => { shown = true; }, hide: () => { shown = false; }, onClick: (cb: () => void) => { clicks.push(cb); }, offClick: (cb: () => void) => { const i = clicks.indexOf(cb); if (i >= 0) clicks.splice(i, 1); } };
    (window as { Telegram?: unknown }).Telegram = { WebApp: { initData: '', ready: () => undefined, expand: () => undefined, close: () => undefined, BackButton } };
    const press = async () => { await act(async () => { for (const cb of [...clicks]) cb(); }); await flush(); };
    await openDish();
    expect(shown).toBe(true);
    await press();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.location.hash).toBe('#/menu/r1/c1');
    await press();
    expect(window.location.hash).toBe('#/menu/r1');
  });
});
