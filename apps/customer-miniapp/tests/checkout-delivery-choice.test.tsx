// @vitest-environment jsdom
/** Checkout in the real App (API mocked): nothing is pre-selected (neither the way to get the food nor the way to pay), and no order leaves without every answer. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  walking: true, pickup: true,
  nearby: null as { meters: number; walkMinutes: number } | null,
  companies: [{ id: 'tx1', name: 'Joxa taxi' }],
  fare: undefined as unknown, courier: undefined as unknown,
  cash: true, me: {} as Record<string, unknown>,
  createOrder: vi.fn(() => new Promise(() => undefined)),
  scroll: vi.fn(),
}));
vi.mock('../src/lib/api', async orig => {
  const real = await orig<typeof import('../src/lib/api')>();
  const api = new Proxy({} as Record<string, unknown>, { get: (_t, k: string) => {
    if (k === 'config') return async () => ({});
    if (k === 'me') return async () => mock.me;
    if (k === 'taxiCompanies') return async () => ({ companies: mock.companies });
    if (k === 'quote') return async () => ({ ok: true, lines: [], totalSom: 30_000, estimatedPrepMinutes: 20, walkingAvailable: mock.walking, pickupAvailable: mock.pickup, pickupAddress: 'Avto shox bekat', nearby: mock.nearby, fare: mock.fare, courier: mock.courier, paymentOptions: { card: { state: 'FREE' }, cash: mock.cash ? { available: true, maxSom: 1_000_000 } : { available: false, reason: 'OFF' } } });
    if (k === 'createOrder') return mock.createOrder;
    return () => new Promise(() => undefined);
  } });
  return { ...real, api };
});
import { ApiError } from '../src/lib/api';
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
const ME = { id: 'u1', displayName: 'Ali', phone: '+998901234567', addresses: [{ id: 'a1', label: 'Uy', addressText: 'Akmal Gold', lat: 40.03, lng: 65.66 }], defaultAddressId: 'a1' };
const radios = (id: string) => [...document.querySelectorAll(`#${id} [role=radio]`)].map(b => ({ name: b.querySelector('b')!.textContent, on: b.getAttribute('aria-checked') === 'true' }));
const ways = () => radios('co-way');
const cta = () => document.querySelector('.fbar .fbtn') as HTMLButtonElement;
const tap = (text: string) => fireEvent.click(screen.getByText(text));
const sent = () => (mock.createOrder.mock.calls as unknown as Array<[Record<string, unknown>]>)[0]![0];

beforeEach(() => { mock.nearby = null; mock.fare = undefined; mock.courier = undefined; mock.walking = true; mock.pickup = true; mock.cash = true; mock.me = ME; mock.createOrder.mockReset(); mock.createOrder.mockImplementation(() => new Promise(() => undefined)); mock.scroll.mockClear(); window.localStorage.clear(); window.sessionStorage.clear(); });
afterEach(cleanup);

it('nothing is selected at first: no way to get the food, no way to pay; the taxi company is never named', async () => {
  await open();
  expect(ways()).toEqual([{ name: 'Kuryer olib keladi', on: false }, { name: 'Restoran olib keladi', on: false }, { name: 'O‘zim olib ketaman', on: false }]);
  expect(radios('co-pay')).toEqual([{ name: 'Karta', on: false }, { name: 'Naqd', on: false }]);
  expect(cta().textContent).toContain('Yuqoridan tanlang');
  expect(document.body.textContent).not.toMatch(/joxa|taksi/i);
});

it('the button marks the unanswered question and never sends the order before both answers', async () => {
  await open();
  fireEvent.click(cta()); await wait(80);
  expect(document.querySelector('#co-way .co-card')!.className).toContain('need');
  expect((mock.scroll.mock.contexts[0] as Element).id).toBe('co-way');
  tap('Kuryer olib keladi');
  expect(document.querySelector('.need')).toBeNull();
  expect(cta().textContent).toContain('To‘lov turini tanlang');
  fireEvent.click(cta()); await wait(80);
  expect(document.querySelector('#co-pay .co-card')!.className).toContain('need');
  expect(mock.createOrder).not.toHaveBeenCalled();
  tap('Karta');
  expect(cta().textContent).toContain('Buyurtma berish');
  fireEvent.click(cta()); await wait(0);
  expect(sent()).toMatchObject({ taxiCompanyId: 'tx1', addressId: 'a1' });
  expect(sent()).not.toHaveProperty('paymentMethod');
});

it('paying first and choosing the way last is refused the same way', async () => {
  await open();
  tap('Naqd');
  expect(cta().textContent).toContain('Olish usulini tanlang');
  fireEvent.click(cta()); await wait(80);
  expect(mock.createOrder).not.toHaveBeenCalled();
});

it('card only: the single way to pay still has to be tapped', async () => {
  mock.cash = false;
  await open();
  expect(radios('co-pay')).toEqual([{ name: 'Karta', on: false }]);
  tap('Kuryer olib keladi'); fireEvent.click(cta()); await wait(80);
  expect(mock.createOrder).not.toHaveBeenCalled();
});

it('two taps in the same moment send one order', async () => {
  await open();
  tap('Restoran olib keladi'); tap('Naqd');
  fireEvent.click(cta()); fireEvent.click(cta()); await wait(0);
  expect(mock.createOrder).toHaveBeenCalledTimes(1);
  expect(sent()).toMatchObject({ deliveryPreference: 'WALK_OK', addressId: 'a1', paymentMethod: 'CASH' });
  expect(sent()).not.toHaveProperty('taxiCompanyId');
});

it('pickup needs no address and no courier', async () => {
  mock.me = { ...ME, addresses: [], defaultAddressId: null };
  await open();
  tap('O‘zim olib ketaman'); tap('Naqd');
  expect(screen.getByText('Avto shox bekat')).toBeTruthy();
  fireEvent.click(cta()); await wait(0);
  expect(sent()).toMatchObject({ deliveryPreference: 'PICKUP', paymentMethod: 'CASH' });
  for (const k of ['taxiCompanyId', 'addressId', 'address']) expect(sent()).not.toHaveProperty(k);
});

it('no address: the button asks for it instead of ordering', async () => {
  mock.me = { ...ME, addresses: [], defaultAddressId: null };
  await open();
  tap('Kuryer olib keladi'); tap('Karta');
  expect(cta().textContent).toContain('Manzilni kiriting');
  fireEvent.click(cta()); await wait(20);
  expect(mock.createOrder).not.toHaveBeenCalled();
  expect(document.querySelector('.map-overlay')).toBeTruthy();
});

it('no phone: the button opens the phone sheet, an incomplete number is not taken, a full one is sent', async () => {
  mock.me = { ...ME, phone: null };
  await open();
  tap('Kuryer olib keladi'); tap('Karta');
  expect(cta().className).toContain('next');
  fireEvent.click(cta());
  const field = screen.getByLabelText('Telefon raqami');
  fireEvent.change(field, { target: { value: '90 123' } });
  tap('Tayyor');
  expect(screen.getByRole('alert').textContent).toContain('Raqam to‘liq emas');
  fireEvent.change(field, { target: { value: '901234568' } });
  tap('Tayyor');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(cta()); await wait(0);
  expect(sent()).toMatchObject({ phone: '+998901234568' });
});

it('within a short walk: the distance is shown and there is no courier at all', async () => {
  mock.nearby = { meters: 170, walkMinutes: 3 };
  await open();
  expect(screen.getByText('BOBUR OSH 170 metr narida, piyoda 3 daqiqa')).toBeTruthy();
  expect(ways()).toEqual([{ name: 'Restoran olib keladi', on: false }, { name: 'O‘zim olib ketaman', on: false }]);
});

it('within a short walk, but the restaurant offers neither walking nor pickup: the courier stays, or nothing could be ordered', async () => {
  mock.nearby = { meters: 170, walkMinutes: 3 }; mock.walking = false; mock.pickup = false;
  await open();
  expect(ways().map(x => x.name)).toEqual(['Kuryer olib keladi']);
  expect(screen.queryByText(/metr narida/)).toBeNull();
});

it('a lost connection keeps the same order key, so sending again cannot make a second order', async () => {
  mock.createOrder.mockImplementation(() => Promise.reject(new ApiError(0, 'NETWORK')));
  await open();
  tap('Kuryer olib keladi'); tap('Karta');
  fireEvent.click(cta()); await wait(10);
  expect(cta().textContent).toContain('Qayta yuborish');
  fireEvent.click(cta()); await wait(10);
  const keys = (mock.createOrder.mock.calls as unknown as Array<[{ checkoutKey: string }]>).map(c => c[0].checkoutKey);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
});

const FARE = { ok: true, som: 17_500, baseSom: 14_500, surchargeSom: 3_000, roadM: 3_620, reason: 'LOAD' };
it('the price of the way is seen before ordering, with the reason why it is high, and travels with the order', async () => {
  mock.fare = FARE;
  await open();
  expect(screen.getByText('17 500 so‘m · 3,6 km')).toBeTruthy();
  tap('Ortiqcha yuklama sababli narx baland');
  const sheet = screen.getByRole('dialog', { name: 'Kuryer narxi' }).textContent!;
  for (const x of ['14 500', '+3 000', '17 500', 'narxingiz o‘zgarmaydi']) expect(sheet).toContain(x);
  tap('Tushunarli');
  tap('Kuryer olib keladi'); tap('Karta');
  expect(document.querySelector('.co-bill')!.textContent).toBe('Taom30 000 so‘mKuryer3,6\u00a0km17 500 so‘mJami47 500 so‘mTaom puli kartaga, kuryer puli o‘ziga beriladi');
  expect(cta().textContent).toContain('47 500');
  fireEvent.click(cta()); await wait(0);
  expect(sent()).toMatchObject({ taxiCompanyId: 'tx1', expectedTotalSom: 30_000, expectedDeliveryFeeSom: 17_500 });
});

it('where the platform collects the card money, the way goes on the card with the food; in cash everything goes to the courier', async () => {
  mock.fare = { ...FARE, onCard: true };
  await open();
  tap('Kuryer olib keladi'); tap('Karta');
  expect(document.querySelector('.co-bill')!.textContent).toContain('Hammasi bitta to‘lovda, kartaga');
  expect(cta().textContent).toContain('47 500');
  fireEvent.click(cta()); await wait(0);
  expect(sent()).toMatchObject({ expectedDeliveryFeeSom: 17_500, deliveryFeeOnCard: true });
  cleanup(); mock.createOrder.mockClear();
  await open();
  tap('Kuryer olib keladi'); tap('Naqd');
  expect(document.querySelector('.co-bill')!.textContent).toContain('Hammasini kuryerga naqd berasiz');
  fireEvent.click(cta()); await wait(0);
  expect(sent()).not.toHaveProperty('deliveryFeeOnCard');
});

it('collecting the food costs no way: no split, no price of the way in the order', async () => {
  mock.fare = FARE;
  await open();
  tap('Ortiqcha yuklama sababli narx baland'); tap('O‘zim olib ketaman, bepul'); tap('Naqd');
  expect(document.querySelector('.co-bill')).toBeNull();
  expect(cta().textContent).toContain('30 000');
  fireEvent.click(cta()); await wait(0);
  expect(sent()).toMatchObject({ deliveryPreference: 'PICKUP' });
});

it('the price moved while ordering: both prices are shown and only an agreement sends the order again', async () => {
  mock.fare = { ...FARE, som: 14_500, surchargeSom: 0, reason: null };
  mock.createOrder.mockImplementationOnce(async () => { mock.fare = FARE; throw new ApiError(409, 'NARX_OZGARGAN', { currentTotalSom: 30_000, currentDeliveryFeeSom: 17_500 }); });
  await open();
  tap('Kuryer olib keladi'); tap('Naqd');
  fireEvent.click(cta()); await wait(20);
  const sheet = screen.getByRole('dialog', { name: 'Kuryer narxi hozir o‘zgardi' }).textContent!;
  expect(sheet).toContain('14 500'); expect(sheet).toContain('Buyurtma hali yuborilmadi.');
  expect(mock.createOrder).toHaveBeenCalledTimes(1);
  tap('17 500 so‘mga roziman'); await wait(0);
  expect(mock.createOrder).toHaveBeenCalledTimes(2);
  const calls = mock.createOrder.mock.calls as unknown as Array<[Record<string, unknown>]>;
  expect(calls[1]![0]).toMatchObject({ expectedDeliveryFeeSom: 17_500, paymentMethod: 'CASH' });
  expect(calls[1]![0].checkoutKey).toBe(calls[0]![0].checkoutKey);
});

it('a DS courier by kilometres is paid at the door; a zone price without the tariff stays on the card as before', async () => {
  mock.courier = { modeEnabled: true, available: true, priceSom: 17_500, taxiBackup: true }; mock.fare = FARE;
  await open();
  tap('Kuryer olib keladi'); tap('Karta');
  expect(document.querySelector('.co-bill')!.textContent).toContain('17 500 so‘m');
  expect(cta().textContent).toContain('47 500');
  cleanup();
  mock.courier = { modeEnabled: true, available: true, priceSom: 8_000, taxiBackup: true }; mock.fare = null;
  await open();
  expect(screen.getByText('Qat’iy narx: 8 000 so‘m')).toBeTruthy();
  tap('Kuryer olib keladi'); tap('Karta');
  expect(document.querySelector('.co-bill')).toBeNull();
  expect(cta().textContent).toContain('38 000');
});
