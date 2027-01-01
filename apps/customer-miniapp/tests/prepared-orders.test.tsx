// @vitest-environment jsdom
/** The order an administrator put together: the customer sees what it is and answers; nothing is said to be ordered before "Tasdiqlayman". */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ preparedOrders: vi.fn(), confirmPrepared: vi.fn(), declinePrepared: vi.fn() }));
vi.mock('../src/lib/api', async orig => ({ ...(await orig<typeof import('../src/lib/api')>()), api: mock }));
import { PreparedOrders } from '../src/components/PreparedOrders';
import { ApiError } from '../src/lib/apiError';

const p = { id: 'p1', restaurantName: 'Sifat food', restaurantKind: 'RESTAURANT', lines: [{ name: 'Osh', quantity: 2, subtotalSom: 80_000 }], totalSom: 85_000, deliveryFeeSom: 12_000,
  delivery: 'COURIER', address: 'Navoiy 5', expiresAt: new Date(Date.now() + 60_000).toISOString() };
beforeEach(() => { mock.preparedOrders.mockResolvedValue({ prepared: [p] }); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const digits = (s: string | null) => (s ?? '').replace(/\D/g, '');

it('shows the whole sum and opens the order after a yes', async () => {
  const go = vi.fn();
  mock.confirmPrepared.mockResolvedValue({ order: { id: 'o9' } });
  const { container } = render(<PreparedOrders go={go} />);
  const yes = await screen.findByText('Tasdiqlayman');
  expect(digits(container.querySelector('li.sum b')!.textContent)).toBe('97000');
  expect(screen.getByText('Platforma xizmati')).toBeTruthy();
  fireEvent.click(yes); fireEvent.click(yes);
  await waitFor(() => expect(go).toHaveBeenCalledWith({ name: 'order', id: 'o9' }));
  expect(mock.confirmPrepared).toHaveBeenCalledTimes(1);
});
it('a no removes the card; an expired one leaves too', async () => {
  mock.declinePrepared.mockResolvedValue({ ok: true });
  render(<PreparedOrders go={vi.fn()} />);
  fireEvent.click(await screen.findByText('Kerak emas'));
  await waitFor(() => expect(screen.queryByText('Kerak emas')).toBeNull());
  cleanup();
  mock.confirmPrepared.mockRejectedValue(new ApiError(409, 'TAYYOR_BUYURTMA_ESKIRGAN'));
  render(<PreparedOrders go={vi.fn()} />);
  fireEvent.click(await screen.findByText('Tasdiqlayman'));
  await waitFor(() => expect(screen.queryByText('Tasdiqlayman')).toBeNull());
});
it('a moved price is said, nothing is ordered; an old server shows nothing', async () => {
  const go = vi.fn();
  mock.confirmPrepared.mockRejectedValue(new ApiError(409, 'NARX_OZGARGAN'));
  render(<PreparedOrders go={go} />);
  fireEvent.click(await screen.findByText('Tasdiqlayman'));
  expect((await screen.findByRole('alert')).textContent).toContain('Narx o‘zgardi');
  expect(go).not.toHaveBeenCalled();
  cleanup();
  mock.preparedOrders.mockRejectedValue(new ApiError(404, 'NOT_FOUND'));
  const { container } = render(<PreparedOrders go={go} />);
  await waitFor(() => expect(mock.preparedOrders).toHaveBeenCalledTimes(2));
  expect(container.textContent).toBe('');
});
