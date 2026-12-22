// @vitest-environment jsdom
/** The profile's "add to home screen" row next to the Play Market row, in the real App (API mocked), and its Telegram call. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const add = vi.hoisted(() => {
  const fn = vi.fn();
  (window as unknown as { Telegram?: unknown }).Telegram = { WebApp: { initData: 'signed', platform: 'android', ready() {}, expand() {}, close() {}, isVersionAtLeast: () => true,
    addToHomeScreen: fn, checkHomeScreenStatus: (cb: (s: string) => void) => cb('unknown'), onEvent() {}, offEvent() {} } };
  return fn;
});
vi.mock('../src/lib/api', async orig => {
  const real = await orig<typeof import('../src/lib/api')>();
  const api = new Proxy({} as Record<string, unknown>, { get: (_t, k: string) => {
    if (k === 'config') return async () => ({});
    if (k === 'me') return async () => ({ id: 'u1', displayName: 'Ali', phone: '+998901234567', addresses: [] });
    return () => new Promise(() => undefined);
  } });
  return { ...real, api };
});
import { App } from '../src/App';
import { AppProvider } from '../src/state';

const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });
afterEach(cleanup);

it('Android: both rows are in the profile and the second one asks Telegram', async () => {
  window.scrollTo = () => undefined;
  window.location.hash = '#/profile';
  render(<AppProvider><App /></AppProvider>);
  await flush(); await flush(); await flush();
  expect(screen.getByText('Ilovani Play Marketdan yuklash')).toBeTruthy();
  fireEvent.click(screen.getByText('Telefon ekraniga qo‘shish'));
  expect(add).toHaveBeenCalledTimes(1);
});
