export type Route =
  | { name: 'home' }
  | { name: 'menu'; id: string; cat?: string }
  | { name: 'reviews'; id: string }
  | { name: 'cart' }
  | { name: 'checkout' }
  | { name: 'order'; id: string }
  | { name: 'orders' }
  | { name: 'history' }
  | { name: 'reserve'; id: string }
  | { name: 'reservation'; id: string }
  | { name: 'reservations' }
  | { name: 'profile' }
  | { name: 'support' }
  | { name: 'ticket'; id: string }
  /** A conversation with a restaurant about the food: an existing one, or a new one about an order / a restaurant. */
  | { name: 'feedback'; id?: string | undefined; orderId?: string | undefined; restaurantId?: string | undefined }
  /** No orderId = a general question (the help tab); with one, the conversation is about that order. */
  | { name: 'supportNew'; orderId?: string | undefined };

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Hash routes (#/menu/<id>) work under any static host and inside Telegram without server-side routing. Unknown input -> home. */
export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [a, b] = parts;
  if (parts.length === 0) return { name: 'home' };
  if (a === 'menu' && b && ID.test(b) && parts.length === 2) return { name: 'menu', id: b };
  if (a === 'menu' && b && ID.test(b) && parts.length === 3 && parts[2] && ID.test(parts[2])) return { name: 'menu', id: b, cat: parts[2] };
  if (a === 'reviews' && b && ID.test(b) && parts.length === 2) return { name: 'reviews', id: b };
  if (a === 'order' && b && ID.test(b) && parts.length === 2) return { name: 'order', id: b };
  if (a === 'reserve' && b && ID.test(b) && parts.length === 2) return { name: 'reserve', id: b };
  if (a === 'reservation' && b && ID.test(b) && parts.length === 2) return { name: 'reservation', id: b };
  if (a === 'support' && b === 'new' && parts[2] && ID.test(parts[2]) && parts.length === 3) return { name: 'supportNew', orderId: parts[2] };
  if (a === 'support' && b === 'new' && parts.length === 2) return { name: 'supportNew' };
  if (a === 'support' && b && b !== 'new' && ID.test(b) && parts.length === 2) return { name: 'ticket', id: b };
  if (a === 'feedback' && b && ID.test(b) && parts.length === 2) return { name: 'feedback', id: b };
  if (a === 'feedback' && (b === 'order' || b === 'restaurant') && parts[2] && ID.test(parts[2]) && parts.length === 3) return b === 'order' ? { name: 'feedback', orderId: parts[2] } : { name: 'feedback', restaurantId: parts[2] };
  if (parts.length === 1) {
    if (a === 'cart') return { name: 'cart' };
    if (a === 'checkout') return { name: 'checkout' };
    if (a === 'orders') return { name: 'orders' };
    if (a === 'history') return { name: 'history' };
    if (a === 'reservations') return { name: 'reservations' };
    if (a === 'profile') return { name: 'profile' };
    if (a === 'support') return { name: 'support' };
  }
  return { name: 'home' };
}

/**
 * A start parameter -> the first screen: `m_<restaurantId>` = that restaurant's menu (ads and QR codes, t.me/<bot>?startapp=...), `s_<ticketId>` = a support conversation, `f_<chatId>` = a conversation with a restaurant, `o_<orderId>` = that
 * order (the button under the bot's order messages; the server still shows it only to its owner). Anything else -> null (home).
 */
export function routeFromStartParam(p: string | null | undefined): Route | null {
  const m = /^([fmos])_([A-Za-z0-9_-]{1,64})$/.exec(p ?? '');
  if (!m || !m[2]) return null;
  if (m[1] === 's') return { name: 'ticket', id: m[2] }; // the bot's "DS yordam sizga yozdi" ping opens that conversation
  if (m[1] === 'f') return { name: 'feedback', id: m[2] };
  return m[1] === 'o' ? { name: 'order', id: m[2] } : { name: 'menu', id: m[2] };
}

export function routeToHash(r: Route): string {
  switch (r.name) {
    case 'home': return '#/';
    case 'menu': return r.cat ? `#/menu/${r.id}/${r.cat}` : `#/menu/${r.id}`;
    case 'reviews': return `#/reviews/${r.id}`;
    case 'order': return `#/order/${r.id}`;
    case 'reserve': return `#/reserve/${r.id}`;
    case 'reservation': return `#/reservation/${r.id}`;
    case 'reservations': return '#/reservations';
    case 'cart': return '#/cart';
    case 'checkout': return '#/checkout';
    case 'orders': return '#/orders';
    case 'history': return '#/history';
    case 'profile': return '#/profile';
    case 'support': return '#/support';
    case 'ticket': return `#/support/${r.id}`;
    case 'feedback': return r.id ? `#/feedback/${r.id}` : r.orderId ? `#/feedback/order/${r.orderId}` : `#/feedback/restaurant/${r.restaurantId ?? ''}`;
    case 'supportNew': return r.orderId ? `#/support/new/${r.orderId}` : '#/support/new';
  }
}

/** Where "back" goes. Explicit, so the Telegram back button never leaves the app or loops. */
export function parentOf(r: Route): Route | null {
  switch (r.name) {
    case 'home': return null;
    case 'menu': return r.cat ? { name: 'menu', id: r.id } : { name: 'home' };
    case 'cart': return { name: 'home' };
    case 'checkout': return { name: 'cart' };
    case 'order': return { name: 'orders' };
    case 'history': return { name: 'orders' };
    case 'reviews':
    case 'reserve': return { name: 'menu', id: r.id };
    case 'reservation': return { name: 'reservations' };
    case 'reservations': return { name: 'orders' };
    case 'ticket':
    case 'feedback':
    case 'supportNew': return { name: 'support' };
    case 'orders':
    case 'profile':
    case 'support': return { name: 'home' };
  }
}

export const isTab = (r: Route): boolean => r.name === 'home' || r.name === 'cart' || r.name === 'orders' || r.name === 'support' || r.name === 'profile';

/** The ordering flow (basket, checkout, one order): no tab bar, the bottom of the screen belongs to the next step. */
export const isFlow = (r: Route): boolean => r.name === 'cart' || r.name === 'checkout' || r.name === 'order';

/** The floating basket button: any screen while the cart has something, except the basket itself, the checkout (own button) and the support conversation screens (own input). */
export const cartBarVisible = (r: Route, count: number): boolean =>
  count > 0 && !isFlow(r) && r.name !== 'reserve' && r.name !== 'reviews' && r.name !== 'ticket' && r.name !== 'feedback' && r.name !== 'supportNew';
