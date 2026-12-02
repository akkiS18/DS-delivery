// @vitest-environment jsdom
/** The APK with an older versionCode than Play: the home strip, and the full screen below the allowed minimum. Real App, API mocked. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const own = { build: '26' };
vi.mock('@capacitor/app', () => ({ App: { addListener: () => Promise.resolve({ remove: () => undefined }), exitApp: vi.fn(), getInfo: async () => ({ build: own.build, version: '2.3.0', id: 'x', name: 'DS' }) } }));
vi.mock('@capacitor/browser', () => ({ Browser: { open: vi.fn() } }));
vi.mock('../src/lib/platform', async orig => ({ ...(await orig<typeof import('../src/lib/platform')>()), isAndroidApp: true }));

const versions: { latestVersionCode: number | null; minVersionCode: number | null } = { latestVersionCode: 27, minVersionCode: null };
vi.mock('../src/lib/api', async orig => {
  const real = await orig<typeof import('../src/lib/api')>();
  const pending = () => new Promise(() => undefined);
  const api = new Proxy({} as Record<string, unknown>, {
    get: (_t, k: string) => {
      if (k === 'config') return async () => ({ paymentMode: 'MOCK', mockPaymentAvailable: false, currency: 'UZS', androidApp: { ...versions } });
      if (k === 'me') return async () => ({ id: 'u1', name: null, phone: null, addresses: [] });
      return pending;
    },
  });
  return { ...real, api };
});

import { App } from '../src/App';
import { AppProvider } from '../src/state';

const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });
const show = async () => { render(<AppProvider><App /></AppProvider>); await flush(); await flush(); await flush(); };

describe('new app version', () => {
  beforeEach(() => { window.location.hash = '#/'; window.scrollTo = () => undefined; try { window.localStorage.clear(); } catch { /* none */ } });
  afterEach(() => { cleanup(); });

  it('older than Play: the home strip; the cross puts it away', async () => {
    versions.latestVersionCode = 27; versions.minVersionCode = null;
    await show();
    const strip = screen.getByText('Yangi versiya bor — yangilash');
    expect(strip).toBeTruthy();
    fireEvent.click(screen.getAllByLabelText('Yopish').find(b => b.closest('.update-strip'))!);
    await flush();
    expect(screen.queryByText('Yangi versiya bor — yangilash')).toBeNull();
  });

  it('below the minimum: only the update screen', async () => {
    versions.latestVersionCode = 27; versions.minVersionCode = 27;
    await show();
    expect(screen.getByText('Ilovani yangilang')).toBeTruthy();
    expect(screen.queryByText('Bugun nima yeymiz?')).toBeNull();
  });

  it('already the newest: nothing', async () => {
    versions.latestVersionCode = 26; versions.minVersionCode = 25;
    await show();
    expect(screen.queryByText('Yangi versiya bor — yangilash')).toBeNull();
    expect(screen.queryByText('Ilovani yangilang')).toBeNull();
  });
});
