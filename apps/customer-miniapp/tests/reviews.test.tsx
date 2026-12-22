// @vitest-environment jsdom
/** The reviews screen in the real App (API mocked): numbers, texts, an empty restaurant, and sending a review without any order. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  (window as unknown as { Telegram?: unknown }).Telegram = { WebApp: { initData: 'signed', platform: 'android', ready() {}, expand() {}, close() {}, isVersionAtLeast: () => false, onEvent() {}, offEvent() {} } };
  return { reviews: vi.fn(), send: vi.fn() };
});
vi.mock('../src/lib/api', async orig => {
  const real = await orig<typeof import('../src/lib/api')>();
  const api = new Proxy({} as Record<string, unknown>, { get: (_t, k: string) => {
    if (k === 'config') return async () => ({});
    if (k === 'me') return async () => ({ displayName: null, phone: null, addresses: [] });
    if (k === 'reviews') return h.reviews;
    if (k === 'reviewRestaurant') return h.send;
    return () => new Promise(() => undefined);
  } });
  return { ...real, api };
});
import { App } from '../src/App';
import { ratingParts } from '../src/lib/rating';
import { cartBarVisible, parentOf, parseRoute, routeToHash } from '../src/lib/router';
import { AppProvider } from '../src/state';

const empty = { restaurant: { id: 'r1', name: 'Turon' }, rating: null, stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, items: [], nextCursor: null, mine: null };
const one = { ...empty, rating: { avg: 4, count: 2, reviews: 1 }, stars: { 1: 0, 2: 0, 3: 1, 4: 0, 5: 1 }, items: [{ id: 'x', stars: 5, note: 'Joyi shinam', reasons: [], at: '2026-12-20T10:00:00Z', ordered: false, dishes: [] }], mine: { stars: 5, note: 'Joyi shinam', reasons: [] } };
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });
const open = async () => { window.scrollTo = () => undefined; window.location.hash = '#/reviews/r1'; render(<AppProvider><App /></AppProvider>); await flush(); await flush(); };
beforeEach(() => { h.reviews.mockReset(); h.send.mockReset(); });
afterEach(cleanup);

it('the route goes back to the restaurant and hides the basket bar', () => {
  const r = { name: 'reviews', id: 'r1' } as const;
  expect(parseRoute(routeToHash(r))).toEqual(r);
  expect(parentOf(r)).toEqual({ name: 'menu', id: 'r1' });
  expect(cartBarVisible(r, 3)).toBe(false);
  expect(ratingParts({ avg: 4.5, count: 18, reviews: 7 })).toBe('18 ta baho • 7 ta sharh');
  expect(ratingParts({ avg: 5, count: 1, reviews: 0 })).toBe('1 ta baho');
});

it('an empty restaurant invites the first review; stars are required, the text is not', async () => {
  h.reviews.mockResolvedValue(empty);
  h.send.mockResolvedValue(one);
  await open();
  expect(screen.getByText('Hali baho yo‘q')).toBeTruthy();
  fireEvent.click(screen.getByText('Baho va sharh qoldirish'));
  expect((screen.getByText('Yulduzni tanlang') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByLabelText('5 yulduz'));
  fireEvent.change(screen.getByLabelText('Sharhingiz (ixtiyoriy)'), { target: { value: ' Joyi shinam ' } });
  fireEvent.click(screen.getByText('Yuborish'));
  await flush();
  expect(h.send).toHaveBeenCalledWith('r1', { stars: 5, note: 'Joyi shinam' });
  expect(screen.getByText('Joyi shinam')).toBeTruthy();
  expect(screen.getByText('Sharhimni o‘zgartirish')).toBeTruthy();
});

it('a failed send keeps the form and what was typed', async () => {
  h.reviews.mockResolvedValue(empty);
  h.send.mockRejectedValue(new Error('x'));
  await open();
  fireEvent.click(screen.getByText('Baho va sharh qoldirish'));
  fireEvent.click(screen.getByLabelText('2 yulduz'));
  fireEvent.click(screen.getByText('Sovuq edi'));
  fireEvent.change(screen.getByLabelText('Sharhingiz (ixtiyoriy)'), { target: { value: 'Sovib qolibdi' } });
  fireEvent.click(screen.getByText('Yuborish'));
  await flush();
  expect(h.send).toHaveBeenCalledWith('r1', { stars: 2, reasons: ['COLD'], note: 'Sovib qolibdi' });
  expect((screen.getByLabelText('Sharhingiz (ixtiyoriy)') as HTMLTextAreaElement).value).toBe('Sovib qolibdi');
});
