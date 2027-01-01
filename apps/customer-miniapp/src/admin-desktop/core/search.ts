import { fold } from './format';
import type { Order, RestaurantRow } from './types';

/** What the quick search (Ctrl K) finds on this computer at once; customers and old orders come from the server. */
export function findOrders(orders: Order[], q: string): Order[] {
  const f = fold(q).replace(/^#/, ''), digits = q.replace(/\D/g, '');
  if (!f) return [];
  const rank = (o: Order): number => {
    if (o.code.toLowerCase().startsWith(f)) return 0;
    if (digits.length >= 4 && (o.customer.phone ?? '').replace(/\D/g, '').includes(digits)) return 1;
    if (o.customer.name && fold(o.customer.name).includes(f)) return 2;
    if (fold(o.restaurantName).includes(f)) return 3;
    return 9;
  };
  const seen = new Set<string>();
  return orders.map(o => [rank(o), o] as const).filter(([r, o]) => r < 9 && !seen.has(o.code) && Boolean(seen.add(o.code)))
    .sort((a, b) => a[0] - b[0] || b[1].createdAt.localeCompare(a[1].createdAt)).slice(0, 5).map(x => x[1]);
}

export function findRestaurants(list: RestaurantRow[], q: string): RestaurantRow[] {
  const f = fold(q);
  if (!f) return [];
  return list.filter(r => r.isActive && fold(r.name).split(' ').some((_, i, all) => all.slice(i).join(' ').startsWith(f))).slice(0, 4);
}

/** The server looks people up by a name of 2+ letters, 5+ digits of a phone, or an order code. */
export const askServer = (q: string): boolean => { const t = q.trim(); return /^[+\d\s-]+$/.test(t) ? t.replace(/\D/g, '').length >= 5 : t.length >= 2; };
