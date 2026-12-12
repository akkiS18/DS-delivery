// @vitest-environment jsdom
/** Checkout in the real App (API mocked): nothing is pre-selected, the order button leads to the choice, and a close customer is offered no courier. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  walking: true, pickup: true,
  nearby: null as { meters: number; walkMinutes: number } | null,
  companies: [{ id: 'tx1', name: 'Joxa taxi' }],
  createOrder: vi.fn(() => new Promise(() => undefined)),
  scroll: vi.fn(),
}));
vi.mock('../src/lib/api', async orig => {
  const real = await orig<typeof import('../src/lib/api')>();
  const api = new Proxy({} as Record<string, unknown>, { get: (_t, k: string) => {
    if (k === 'config') return async () => ({});
    if (k === 'me') return async () => ({ id: 'u1', displayName: 'Ali', phone: '+998901234567', addresses: [{ id: 'a1', label: 'Uy', addressText: 'Akmal Gold', lat: 40.03, lng: 65.66 }], defaultAddressId: 'a1' });
    if (k === 'taxiCompanies') return async () => ({ companies: mock.companies });
    if (k === 'quote') return async () => ({ ok: true, lines: [], totalSom: 30_000, estimatedPrepMinutes: 20, walkingAvailable: mock.walking, pickupAvailable: mock.pickup, pickupAddress: 'Avto shox bekat', nearby: mock.nearby });
    if (k === 'createOrder') return mock.createOrder;
    return () => new Promise(() => undefined);
  } });
  return { ...real, api };
});
import { App } from '../src/App';
import { STORAGE_KEY } from '../src/lib/cart';
import { AppProvider } from '../src/state';

const wait = (ms: number) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const open = async () => {
  window.scrollTo = () => undefined;
  Element.prototype.scrollIntoView = mock.scroll;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ restaurantId: 'r1', restaurantName: 'BOBUR OSH', lines: [{ productId: 'p1', name: 'Osh', priceSom: 30_000, quantity: 1 }] }));
  window.localStorage.setItem('ds.taxiChoice.v1', 'tx1'); // what an earlier version remembered must not pre-select anything
  window.location.hash = '#/checkout';
  render(<AppProvider><App /></AppProvider>);
  await wait(20); await wait(20);
};
const tiles = () => [...document.querySelectorAll('.tiles .tile')].map(b => ({ name: b.querySelector('.tile-title')!.textContent, on: b.getAttribute('aria-checked') === 'true' }));
const order = () => fireEvent.click(document.querySelector('.btn-split')!.closest('button')!);

beforeEach(() => { mock.nearby = null; mock.walking = true; mock.pickup = true; mock.createOrder.mockClear(); mock.scroll.mockClear(); window.localStorage.clear(); window.sessionStorage.clear(); });
afterEach(cleanup);

it('far away: the courier is first, nothing is selected, and the taxi company is never named', async () => {
  await open();
  expect(tiles()).toEqual([{ name: 'Kuryer', on: false }, { name: 'Piyoda', on: false }, { name: 'O‘zim olib ketaman', on: false }]);
  expect(document.body.textContent).not.toMatch(/joxa|taksi/i);
  expect(screen.queryByText(/Restoran yaqin/)).toBeNull();
});

it('ordering without a choice: no order, a toast, and the page scrolls to the choice', async () => {
  await open();
  order(); await wait(80);
  expect(mock.createOrder).not.toHaveBeenCalled();
  expect(document.querySelector('.toast')?.textContent).toBe('Yetkazish usulini tanlang');
  expect((mock.scroll.mock.contexts[0] as Element).id).toBe('co-delivery');
  expect(document.querySelector('.tiles')!.className).toContain('need');
});

it('within a short walk: the distance is shown and there is no courier at all', async () => {
  mock.nearby = { meters: 170, walkMinutes: 3 };
  await open();
  expect(screen.getByText('Restoran yaqin: 170 m, piyoda taxminan 3 daqiqa')).toBeTruthy();
  expect(tiles().map(x => x.name)).toEqual(['Piyoda', 'O‘zim olib ketaman']);
  expect(tiles().some(x => x.on)).toBe(false);
  order(); await wait(80);
  expect(mock.createOrder).not.toHaveBeenCalled();
  expect(document.querySelector('.toast')?.textContent).toBe('Yetkazish usulini tanlang');
});

it('within a short walk, but the restaurant offers neither walking nor pickup: the courier stays, or nothing could be ordered', async () => {
  mock.nearby = { meters: 170, walkMinutes: 3 }; mock.walking = false; mock.pickup = false;
  await open();
  expect(tiles().map(x => x.name)).toEqual(['Kuryer']);
  expect(screen.queryByText(/Restoran yaqin/)).toBeNull();
});

it('pickup is ordered at once, without an address or a taxi', async () => {
  await open();
  fireEvent.click(screen.getByText('O‘zim olib ketaman'));
  order(); await wait(0);
  const body = (mock.createOrder.mock.calls as unknown as Array<[Record<string, unknown>]>)[0]![0];
  expect(body).toMatchObject({ deliveryPreference: 'PICKUP' });
  expect(body).not.toHaveProperty('taxiCompanyId');
  expect(body).not.toHaveProperty('addressId');
});

it('courier: the fare question first, then the chosen service; changing to walking drops it', async () => {
  await open();
  fireEvent.click(screen.getByText('Kuryer'));
  expect(tiles()[0]).toEqual({ name: 'Kuryer', on: true });
  order(); await wait(0);
  expect(mock.createOrder).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Ortga'));
  fireEvent.click(screen.getByText('Piyoda'));
  expect(tiles().filter(x => x.on).map(x => x.name)).toEqual(['Piyoda']);
  order(); await wait(0);
  fireEvent.click(screen.getByText('Ha, tushundim')); await wait(0);
  const body = (mock.createOrder.mock.calls as unknown as Array<[Record<string, unknown>]>)[0]![0];
  expect(body).toMatchObject({ deliveryPreference: 'WALK_OK', addressId: 'a1' });
  expect(body).not.toHaveProperty('taxiCompanyId');
});
