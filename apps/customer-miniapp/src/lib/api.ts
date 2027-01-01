import type { CancelOffers } from './cancelReasons';
import { ApiError } from './apiError';
import { apiOrigin, isAndroidApp } from './platform';
import { dropGuestToken, getGuestToken } from './session';
import { getInitData } from './telegram';
import { ensureWebSession, renewWebSession, WEB_HEADERS } from './webSession';
import type { HomeFare, PublicPricing, FeedbackChat, FeedbackOptions, FeedbackThread, Address, AppConfig, Banner, LinkStatus, MenuResponse, OrderSummary, OrderView, PreparedOrder, ShortageChange, ShortageQuote, Profile, QuoteResponse, ReservationView, Restaurant, ReviewsResponse, SearchResponse, TaxiOption, TicketSummary, TicketThread } from './types';
import type { Landmark } from './landmarks';

export { ApiError };

const PATH = '/api/v1/miniapp';

interface Opts { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown; signal?: AbortSignal | undefined }

/**
 * Telegram: `Authorization: tma <initData>` (signed by Telegram). Android app: `Authorization: Bearer <guest session>` (issued by the server).
 * A plain browser (the iPhone web app): an HttpOnly cookie, see webSession.ts. Either way the server derives the customer from the credential; nothing in a body or query names a customer. Failures are normalised to
 * ApiError so screens never parse HTTP themselves.
 */
async function authorization(): Promise<{ headers: Record<string, string>; guestToken: string | null; web: number | null }> {
  if (isAndroidApp) {
    const guestToken = await getGuestToken();
    return { headers: { Authorization: `Bearer ${guestToken}` }, guestToken, web: null };
  }
  const initData = getInitData();
  if (!initData) return { headers: { ...WEB_HEADERS }, guestToken: null, web: await ensureWebSession() };
  return { headers: { Authorization: `tma ${initData}` }, guestToken: null, web: null };
}

export async function request<T>(path: string, opts: Opts = {}, retried = false): Promise<T> {
  let auth: Awaited<ReturnType<typeof authorization>>;
  try { auth = await authorization(); }
  catch (e) { throw e instanceof ApiError ? e : new ApiError(0, e instanceof Error && e.message.startsWith('API_URL') ? e.message : 'NETWORK'); }
  // Every non-GET request carries an explicit JSON body (`{}` when there is none). The native HTTP layer of the Android app labels a
  // bodiless POST as form-urlencoded and the server answers 415; a JSON `{}` is accepted by every route and ignored by those without a body.
  const reqBody = opts.body !== undefined ? opts.body : (opts.method && opts.method !== 'GET' ? {} : undefined);
  let res: Response;
  try {
    res = await fetch(`${apiOrigin()}${PATH}${path}`, {
      method: opts.method ?? 'GET',
      headers: { ...auth.headers, ...(reqBody !== undefined ? { 'Content-Type': 'application/json' } : {}), Accept: 'application/json' },
      ...(reqBody !== undefined ? { body: JSON.stringify(reqBody) } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
      cache: 'no-store',
      ...(auth.web !== null ? { credentials: 'same-origin' as const } : {}),
    });
  } catch (err) {
    if ((err as { name?: string }).name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK');
  }
  if (res.status === 204) return undefined as T;
  let payload: unknown = null;
  try { payload = await res.json(); } catch { /* empty or non-JSON body */ }
  if (res.status === 401 && auth.guestToken && !retried) {
    // The server no longer knows this session (expired / revoked). Forget it and continue as a new guest once.
    await dropGuestToken(auth.guestToken);
    return request<T>(path, opts, true);
  }
  if (res.status === 401 && auth.web !== null && !retried) {
    try { await renewWebSession(auth.web); } catch (e) { throw e instanceof ApiError ? e : new ApiError(0, 'NETWORK'); }
    return request<T>(path, opts, true);
  }
  if (!res.ok) {
    const p = (payload ?? {}) as { error?: unknown; details?: unknown };
    const retry = Number(res.headers.get('Retry-After'));
    throw new ApiError(res.status, typeof p.error === 'string' ? p.error : `HTTP_${res.status}`, p.details, Number.isFinite(retry) && retry > 0 ? retry : undefined);
  }
  return payload as T;
}

export interface CheckoutBody {
  checkoutKey: string;
  restaurantId: string;
  items: Array<{ productId: string; quantity: number; grams?: number; sumSom?: number }>;
  expectedTotalSom: number;
  expectedUnitPrices: Record<string, number>;
  addressId?: string;
  address?: { label?: string; addressText: string; lat?: number; lng?: number; save?: boolean };
  phone?: string;
  /** The taxi service the customer picked; omitted = the server assigns one. */
  taxiCompanyId?: string;
  /** CARD (default) or CASH on delivery. */
  paymentMethod?: 'CARD' | 'CASH';
  /** WALK_OK = "my home is close, the restaurant may bring it on foot" (the restaurant decides; otherwise a taxi comes). Omitted = taxi.
   *  PICKUP = "O‘zim olib ketaman": the customer collects it at the restaurant; then no address and no taxi service are sent.
   *  COURIER = fixed-price DS Kuryer delivery inside mapped zones. */
  deliveryPreference?: 'WALK_OK' | 'PICKUP' | 'COURIER';
  expectedDeliveryFeeSom?: number;
  /** The customer saw one card sum, food + way (`fare.onCard`). */
  deliveryFeeOnCard?: true;
}

export interface ReservationBody {
  checkoutKey: string;
  restaurantId: string;
  /** ISO time with an offset (the restaurant's local time). */
  startsAt: string;
  partySize: number;
  note?: string;
  phone?: string;
}

export const api = {
  config: (signal?: AbortSignal) => request<AppConfig>('/config', { signal }),
  me: (signal?: AbortSignal) => request<Profile>('/me', { signal }),
  deleteAccount: () => request<{ deleted: true; result: 'DELETED' | 'ALREADY_DELETED' } | undefined>('/me', { method: 'DELETE' }),
  setPhone: (phone: string) => request<{ phone: string }>('/me/phone', { method: 'PUT', body: { phone } }),
  setPushToken: (token: string) => request<void>('/me/push-token', { method: 'PUT', body: { token } }),
  addAddress: (a: { label?: string; addressText: string; lat?: number; lng?: number; makeDefault?: boolean }) => request<Address>('/me/addresses', { method: 'POST', body: a }),
  updateAddress: (id: string, a: { label?: string; addressText: string; lat?: number; lng?: number }) => request<Address>(`/me/addresses/${id}`, { method: 'PUT', body: a }),
  deleteAddress: (id: string) => request<void>(`/me/addresses/${id}`, { method: 'DELETE' }),
  setDefaultAddress: (id: string) => request<Address>(`/me/addresses/${id}/default`, { method: 'POST' }),
  landmarks: (signal?: AbortSignal) => request<{ landmarks: Landmark[] }>('/landmarks', { signal }),
  restaurants: (q: string, signal?: AbortSignal) => request<{ restaurants: Restaurant[] }>(`/restaurants${q ? `?q=${encodeURIComponent(q)}` : ''}`, { signal }),
  banners: (signal?: AbortSignal) => request<{ banners: Banner[]; pricing?: PublicPricing | null }>('/banners', { signal }),
  /** null = no km tariff; an older server answers 404. */
  homeFare: (signal?: AbortSignal) => request<{ fare: HomeFare | null }>('/home-fare', { signal }),
  search: (q: string, signal?: AbortSignal) => request<SearchResponse>(`/search?q=${encodeURIComponent(q)}`, { signal }),
  menu: (id: string, signal?: AbortSignal) => request<MenuResponse>(`/restaurants/${encodeURIComponent(id)}/menu`, { signal }),
  quote: (
    restaurantId: string,
    items: Array<{ productId: string; quantity: number; grams?: number; sumSom?: number }>,
    coordsOrSignal?: { lat: number; lng: number } | AbortSignal | null,
    signal?: AbortSignal,
  ) => {
    const isSignal = coordsOrSignal instanceof AbortSignal;
    const coords = isSignal ? null : coordsOrSignal;
    const sig = isSignal ? coordsOrSignal : signal;
    return request<QuoteResponse>('/quote', {
      method: 'POST',
      body: { restaurantId, items, ...(coords ? { lat: coords.lat, lng: coords.lng } : {}) },
      signal: sig,
    });
  },
  taxiCompanies: (signal?: AbortSignal) => request<{ companies: TaxiOption[] }>('/taxi-companies', { signal }),
  createOrder: (body: CheckoutBody) => request<{ order: OrderView; replayed: boolean }>('/orders', { method: 'POST', body }),
  preparedOrders: () => request<{ prepared: PreparedOrder[] }>('/prepared-orders'),
  confirmPrepared: (id: string) => request<{ order: OrderView }>(`/prepared-orders/${encodeURIComponent(id)}/confirm`, { method: 'POST' }),
  declinePrepared: (id: string) => request<{ ok: true }>(`/prepared-orders/${encodeURIComponent(id)}/decline`, { method: 'POST' }),
  orders: (signal?: AbortSignal) => request<{ orders: OrderSummary[] }>('/orders', { signal }),
  order: (id: string, signal?: AbortSignal) => request<{ order: OrderView }>(`/orders/${encodeURIComponent(id)}`, { signal }),
  /** answer = why (optional); `note` only for an unpaid order's "Boshqa sabab". */
  cancelOrder: (id: string, answer?: { reasonCode: string; note?: string } | null) => request<{ order: OrderView }>(`/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: answer ?? {} }),
  /** What the server can do instead of cancelling an unpaid order. */
  cancelOffers: (id: string, signal?: AbortSignal) => request<CancelOffers>(`/orders/${encodeURIComponent(id)}/cancel-offers`, { signal }),
  /** The unpaid order is closed and its dishes are ordered again, in cash or as a pickup: the answer is the NEW order. Safe to repeat. */
  replaceOrder: (id: string, to: 'CASH' | 'PICKUP') => request<{ order: OrderView }>(`/orders/${encodeURIComponent(id)}/replace`, { method: 'POST', body: { to } }),
  /** A dish ran out: what a change costs, make it (or start paying the difference), leave that payment, or cancel the order. */
  shortageQuote: (id: string, change: ShortageChange, signal?: AbortSignal) => request<ShortageQuote>(`/orders/${encodeURIComponent(id)}/shortage/quote`, { method: 'POST', body: change, signal }),
  shortageKeep: (id: string, change: ShortageChange, expectedTotalSom: number) => request<{ order: OrderView }>(`/orders/${encodeURIComponent(id)}/shortage/keep`, { method: 'POST', body: { ...change, expectedTotalSom } }),
  shortageBack: (id: string) => request<{ order: OrderView }>(`/orders/${encodeURIComponent(id)}/shortage/back`, { method: 'POST', body: {} }),
  shortageCancel: (id: string) => request<{ order: OrderView }>(`/orders/${encodeURIComponent(id)}/shortage/cancel`, { method: 'POST', body: {} }),
  /** "Rekvizit band": the queued card order becomes a cash order (the restaurant then accepts it). */
  payCash: (id: string) => request<{ order: OrderView }>(`/orders/${encodeURIComponent(id)}/pay-cash`, { method: 'POST', body: {} }),
  confirmReceived: (id: string) => request<{ order: OrderView }>(`/orders/${encodeURIComponent(id)}/received`, { method: 'POST', body: {} }),
  /** K8: "Yo‘q, olmadim": the order is marked delivered but the customer has no food; an operator calls back. */
  reportNotReceived: (id: string) => request<{ order: OrderView }>(`/orders/${encodeURIComponent(id)}/not-received`, { method: 'POST', body: {} }),
  startTelegramLink: () => request<LinkStatus & { deepLink: string }>('/me/telegram-link', { method: 'POST' }),
  telegramLink: (id: string, signal?: AbortSignal) => request<LinkStatus>(`/me/telegram-link/${encodeURIComponent(id)}`, { signal }),
  confirmTelegramLink: (id: string) => request<{ status: 'COMPLETED'; merged: boolean | null; session: { token: string; expiresAt: string } | null }>(`/me/telegram-link/${encodeURIComponent(id)}/confirm`, { method: 'POST' }),
  cancelTelegramLink: (id: string) => request<LinkStatus>(`/me/telegram-link/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  /** The bank-receipt photo the restaurant attached to a sent refund (base64 JSON; the order's own customer only). */
  refundReceipt: (id: string, signal?: AbortSignal) => request<{ mime: string; dataBase64: string; sentAt: string | null }>(`/orders/${encodeURIComponent(id)}/refund/receipt`, { signal }),
  /** The food, to the restaurant: the caller's conversations and what they may write about; an older server has none of it (404). */
  feedback: (signal?: AbortSignal) => request<{ chats: FeedbackChat[]; options: FeedbackOptions }>('/feedback', { signal }),
  feedbackThread: (id: string, signal?: AbortSignal) => request<FeedbackThread>(`/feedback/${encodeURIComponent(id)}`, { signal }),
  openFeedback: (about: { orderId: string } | { restaurantId: string }, text: string, clientKey: string) => request<{ chatId: string }>('/feedback', { method: 'POST', body: { ...about, text, clientKey } }),
  sendFeedback: (id: string, text: string, clientKey: string) => request<{ chatId: string }>(`/feedback/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text, clientKey } }),
  askRefund: (id: string) => request<{ ticketId: string }>(`/feedback/${encodeURIComponent(id)}/refund`, { method: 'POST', body: {} }),
  /** Support chat: the caller's tickets, one conversation (opening it marks it read), a new ticket for an order, a message, and the unread count. */
  tickets: (signal?: AbortSignal) => request<{ tickets: TicketSummary[] }>('/support', { signal }),
  ticketsUnread: (signal?: AbortSignal) => request<{ unread: number; feedbackUnread?: number }>('/support/unread', { signal }),
  ticket: (id: string, signal?: AbortSignal) => request<TicketThread>(`/support/${encodeURIComponent(id)}`, { signal }),
  openTicket: (orderId: string, message: string) => request<{ ticketId: string; number: number; created: boolean }>(`/orders/${encodeURIComponent(orderId)}/support`, { method: 'POST', body: { message } }),
  /** A general question that is about no order (the server keeps one unresolved of these per customer and returns it when it already exists). */
  openGeneralTicket: (message: string) => request<{ ticketId: string; number: number; created: boolean }>('/support', { method: 'POST', body: { message } }),
  sendTicketMessage: (id: string, text: string, clientKey: string) => request<{ sent: boolean }>(`/support/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text, clientKey } }),
  reviews: (restaurantId: string, cursor?: string, signal?: AbortSignal) => request<ReviewsResponse>(`/restaurants/${encodeURIComponent(restaurantId)}/reviews${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, { signal }),
  /** The caller's one review of a restaurant (a second call changes it); no order needed. */
  reviewRestaurant: (restaurantId: string, body: { stars: number; reasons?: string[]; note?: string }) => request<ReviewsResponse>(`/restaurants/${encodeURIComponent(restaurantId)}/review`, { method: 'PUT', body }),
  /** Rate the food of a delivered order. publicText: this app's form says that other customers read the text. */
  rateOrder: (id: string, body: { stars: number; reasons?: string[]; note?: string; publicText?: boolean }) => request<{ order: OrderView }>(`/orders/${encodeURIComponent(id)}/rating`, { method: 'PUT', body }),
  /** Table reservations: a deposit paid to the restaurant's card books the table. */
  createReservation: (body: ReservationBody) => request<{ reservation: ReservationView; replayed: boolean }>('/reservations', { method: 'POST', body }),
  reservations: (signal?: AbortSignal) => request<{ reservations: ReservationView[] }>('/reservations', { signal }),
  reservation: (id: string, signal?: AbortSignal) => request<{ reservation: ReservationView }>(`/reservations/${encodeURIComponent(id)}`, { signal }),
  mockPay: (id: string) => request<{ order: OrderView }>(`/orders/${encodeURIComponent(id)}/mock-payment`, { method: 'POST' }),
};
