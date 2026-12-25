// @vitest-environment jsdom
/** "Nega bekor qilyapsiz?" on the real order screen (API mocked): what each answer offers, and that cancelling is never blocked. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  orders: {} as Record<string, Record<string, unknown>>,
  offers: null as unknown,
  cancelOrder: vi.fn(), replaceOrder: vi.fn(), menu: vi.fn(),
}));
vi.mock('../src/lib/api', async orig => {
  const real = await orig<typeof import('../src/lib/api')>();
  const api = new Proxy({} as Record<string, unknown>, { get: (_t, k: string) => {
    if (k === 'config') return async () => ({});
    if (k === 'me') return async () => ({ id: 'u1', displayName: 'Ali', phone: '+998901234567', addresses: [], defaultAddressId: null });
    if (k === 'order') return async (id: string) => ({ order: mock.orders[id] });
    if (k === 'cancelOffers') return async () => { if (!mock.offers) throw new real.ApiError(404, 'NOT_FOUND'); return mock.offers; };
    if (k === 'cancelOrder' || k === 'replaceOrder' || k === 'menu') return mock[k];
    return () => new Promise(() => undefined);
  } });
  return { ...real, api };
});
import { App } from '../src/App';
import { ApiError } from '../src/lib/api';
import { STORAGE_KEY } from '../src/lib/cart';
import { AppProvider } from '../src/state';

const order = (over: Record<string, unknown> = {}) => ({
  serverNow: new Date().toISOString(), id: 'o1', code: 'ABC12', status: 'PAYMENT_PENDING', stage: 'PAYMENT_PENDING', closeReason: null, createdAt: new Date().toISOString(),
  restaurantId: 'r1', restaurantName: 'Sifat food', restaurantPhone: '+998 90 111 22 33', reorder: [{ productId: 'p1', quantity: 2 }],
  items: [{ id: 'i1', productId: 'p1', name: 'Lavash', unitSom: 30_000, quantity: 2, subtotalSom: 60_000 }], shortage: null, foodTotalSom: 60_000,
  delivery: { feeSom: 12_000, note: 'TAXI_TARIFF', payAtDoor: false, onCardSom: 12_000, doorSom: 0 }, address: 'Markaz', phone: null, isTest: false,
  payment: { status: 'AWAITING', amountSom: 72_000, mode: 'REAL', queued: false, method: 'CARD', cash: null, instructions: { cardLast4: '4567', cardNumber: '9860120112345674', cardHolder: 'ALI', isTest: false, expiresAt: new Date(Date.now() + 600_000).toISOString() } },
  prep: { chosenMinutes: 0 }, readyAt: null, taxi: null, courier: null, deliveredAt: null, deliveryPreference: 'COURIER', deliveryMode: 'COURIER',
  cancel: { allowed: true, kind: 'UNPAID' }, refund: null, paidAt: null, ...over,
});
const cashPay = { status: 'CASH_PENDING', amountSom: 60_000, mode: 'REAL', queued: false, method: 'CASH', instructions: null, cash: { dueSom: 72_000, foodSom: 60_000, accepted: false, acceptBy: new Date(Date.now() + 600_000).toISOString() } };
const closed = () => order({ status: 'CANCELLED', stage: 'CANCELLED', cancel: { allowed: false, kind: null } });
const wait = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });
const open = async (link: string) => {
  window.scrollTo = () => undefined;
  window.location.hash = '#/order/o1';
  render(<AppProvider><App /></AppProvider>);
  await wait(); await wait();
  fireEvent.click(screen.getByText(link));
  await wait();
};
const answers = () => [...document.querySelectorAll('.cwhy-row > span:first-child')].map(x => x.textContent);
const tap = async (text: string) => { fireEvent.click(screen.getByText(text)); await wait(); };
const PAY = 'To‘lay olmayapman yoki bekor qilaman', WAIT = 'Buyurtmani bekor qilish';

beforeEach(() => {
  window.localStorage.clear(); window.sessionStorage.clear();
  mock.orders = { o1: order() };
  mock.offers = { cash: { dueSom: 72_000 }, pickup: { saveSom: 12_000 } };
  mock.cancelOrder.mockReset().mockImplementation(async () => ({ order: closed() }));
  mock.replaceOrder.mockReset().mockImplementation(async () => { mock.orders.o2 = order({ id: 'o2', code: 'NEW22', payment: cashPay }); return { order: mock.orders.o2 }; });
  mock.menu.mockReset();
});
afterEach(cleanup);

it('card: the answers fit a card order; without one the order can still be cancelled, and no reason is sent', async () => {
  await open(PAY);
  expect(answers()).toEqual(['Karta bilan to‘lay olmadim', 'Kuryer narxi qimmat', 'Boshqa taom tanlamoqchiman', 'Fikrim o‘zgardi', 'Boshqa sabab']);
  expect(screen.queryByText('Naqd to‘layman')).toBeNull(); // an offer opens only with its answer
  await tap('Javobsiz bekor qilish');
  expect(mock.cancelOrder).toHaveBeenCalledWith('o1', null);
  expect(screen.getByText('Buyurtma bekor qilindi')).toBeTruthy();
  expect(screen.getByText('Hech narsa to‘lamaysiz.')).toBeTruthy();
});

it('card trouble -> cash: the new order opens in place of the old one', async () => {
  await open(PAY);
  await tap('Karta bilan to‘lay olmadim');
  expect(screen.getByText(/^Naqd ham bo‘ladi: 72\s000 so‘mni taomni olganda berasiz\.$/)).toBeTruthy();
  await tap('Naqd to‘layman'); await wait();
  expect(mock.replaceOrder).toHaveBeenCalledWith('o1', 'CASH');
  expect(window.location.hash).toBe('#/order/o2');
  expect(document.querySelector('.fsheet')).toBeNull();
  expect(document.body.textContent).toContain('NEW22');
});

it('the courier is dear -> pickup; a refusal keeps the order and the sheet', async () => {
  mock.replaceOrder.mockImplementation(async () => { throw new ApiError(409, 'NARX_OZGARGAN'); });
  await open(PAY);
  await tap('Kuryer narxi qimmat');
  await tap('O‘zim olib ketaman');
  expect(mock.replaceOrder).toHaveBeenCalledWith('o1', 'PICKUP');
  expect(screen.getByText(/Buyurtmangiz joyida turibdi/)).toBeTruthy();
  expect(window.location.hash).toBe('#/order/o1');
  expect(document.querySelector('.fsheet')).toBeTruthy();
});

it('nothing possible (or an older server): the answers stay, no offer is promised, the answer and the words are sent', async () => {
  mock.offers = null;
  await open(PAY);
  await tap('Karta bilan to‘lay olmadim');
  await tap('Kuryer narxi qimmat');
  expect(document.querySelector('.cwhy-offer')).toBeNull();
  await tap('Boshqa sabab');
  fireEvent.change(screen.getByLabelText('Sababni yozing'), { target: { value: '  kech bo‘ldi ' } });
  await tap(WAIT);
  expect(mock.cancelOrder).toHaveBeenCalledWith('o1', { reasonCode: 'OTHER', note: 'kech bo‘ldi' });
  expect(screen.getByText('Hech narsa to‘lamaysiz. Javobingiz uchun rahmat.')).toBeTruthy();
});

it('cash: the restaurant can be called; "no" closes the sheet and changes nothing', async () => {
  mock.orders.o1 = order({ payment: cashPay, delivery: { feeSom: 12_000, note: 'DS_COURIER', payAtDoor: true } });
  await open(WAIT);
  expect(answers()).toEqual(['Kuryer narxi qimmat', 'Restoran javob bermayapti', 'Boshqa taom tanlamoqchiman', 'Fikrim o‘zgardi', 'Boshqa sabab']);
  await tap('Restoran javob bermayapti');
  expect(document.querySelector('.cwhy-offer a')!.getAttribute('href')).toBe('tel:+998901112233');
  await tap('Yo‘q, bekor qilmayman');
  expect(document.querySelector('.fsheet')).toBeNull();
  expect(mock.cancelOrder).not.toHaveBeenCalled();
});

const menu = { restaurant: { id: 'r1', name: 'Sifat food', isOpen: true }, categories: [], products: [{ id: 'p1', name: 'Lavash', priceSom: 30_000, isAvailable: true, description: null }], promotions: [] };
it('other dishes -> the order is cancelled first, then its dishes are in the basket', async () => {
  mock.menu.mockImplementation(async () => { expect(mock.cancelOrder).toHaveBeenCalled(); return menu; });
  await open(PAY);
  await tap('Boshqa taom tanlamoqchiman');
  await tap('Savatga qaytarish'); await wait();
  expect(mock.cancelOrder).toHaveBeenCalledWith('o1', { reasonCode: 'CHANGE_DISHES' });
  expect(window.location.hash).toBe('#/cart');
  expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!).lines.map((l: { productId: string; quantity: number }) => [l.productId, l.quantity])).toEqual([['p1', 2]]);
});

it('the money arrived a moment earlier: no second basket next to a paid order', async () => {
  mock.cancelOrder.mockImplementation(async () => ({ order: order({ status: 'CANCELLATION_REQUESTED', stage: 'CANCELLATION_REQUESTED', cancel: { allowed: false, kind: null }, refund: { status: 'REQUESTED', hasReceipt: false } }) }));
  await open(PAY);
  await tap('Boshqa taom tanlamoqchiman');
  await tap('Savatga qaytarish'); await wait();
  expect(mock.menu).not.toHaveBeenCalled();
  expect(window.location.hash).toBe('#/order/o1');
});
