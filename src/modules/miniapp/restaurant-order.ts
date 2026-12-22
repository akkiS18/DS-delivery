/**
 * Order of restaurants and shops in the customer app (owner decision 2026-12-22). The same for every customer; ratings play NO part.
 *  1. `first`: pinned to the top, in the given order (Turon);
 *  2. everyone else: fewest problems first. A problem is an order the restaurant refused, cancelled or left unanswered, or its app being
 *     switched off for a long time. Recent orders weigh more, so a restaurant that improves climbs back by itself;
 *  3. `last`: held at the very bottom, in the given order (Asl Market, then Sifat Food as the last one) until the owner takes them out.
 * `boost` lowers one restaurant's problem score a little (Tengsiz food).
 * The app itself shows open places above closed ones; this order applies inside each of the two groups.
 */
export const ORDER_PREFS_KEY = 'restaurant_order_prefs';
export const PROBLEM_WINDOW_DAYS = 30;
const HALF_LIFE_DAYS = 7;
/** An unknown restaurant is assumed to fail 1 order in 10, with the weight of 4 orders: one bad order cannot sink a new place. */
const PRIOR_RATE = 0.1;
const PRIOR_WEIGHT = 4;
/** An app that is off overnight is normal; the penalty grows from 12 hours to its maximum at 72 hours. */
const OFFLINE_FROM_H = 12;
const OFFLINE_FULL_H = 72;
const OFFLINE_MAX = 0.4;
const DAY_MS = 86_400_000;

export interface OrderPrefs { first: string[]; last: string[]; boost: Record<string, number> }
export const DEFAULT_ORDER_PREFS: OrderPrefs = { first: ['turon'], last: ['asl-market', 'sifat-food'], boost: { 'tengsiz-food': 0.1 } };

/** The stored setting (JSON in PlatformSetting); anything missing or malformed falls back to the defaults. */
export function parseOrderPrefs(raw: string | null | undefined): OrderPrefs {
  if (!raw) return DEFAULT_ORDER_PREFS;
  try {
    const x = JSON.parse(raw) as Partial<Record<keyof OrderPrefs, unknown>> | null;
    const slugs = (v: unknown, d: string[]) => (Array.isArray(v) && v.every(s => typeof s === 'string') ? (v as string[]) : d);
    const boostOk = x?.boost && typeof x.boost === 'object' && !Array.isArray(x.boost) && Object.values(x.boost).every(n => typeof n === 'number' && Number.isFinite(n));
    return {
      first: slugs(x?.first, DEFAULT_ORDER_PREFS.first), last: slugs(x?.last, DEFAULT_ORDER_PREFS.last),
      boost: boostOk ? (x!.boost as Record<string, number>) : DEFAULT_ORDER_PREFS.boost,
    };
  } catch { return DEFAULT_ORDER_PREFS; }
}

export interface OrderOutcome { at: Date; status: string; cancelReason: string | null; cash: boolean }
export interface RestaurantSignals { outcomes: readonly OrderOutcome[]; lastSeenAt: Date | null }

/** true = the restaurant's fault, false = delivered, null = says nothing about the restaurant (the customer changed their mind, still running). */
export function isProblem(o: Omit<OrderOutcome, 'at'>): boolean | null {
  if (o.status === 'COMPLETED' || o.status === 'DELIVERY_ASSUMED') return false;
  if (o.status === 'RESTAURANT_REJECTED' || o.status === 'RESTAURANT_EXPIRED') return true;
  if (o.status === 'CANCELLED' && o.cancelReason?.startsWith('RESTAURANT_')) return true;
  // A cash order expires only because nobody at the restaurant answered it; a card order expires because the customer did not pay.
  if (o.status === 'PAYMENT_EXPIRED' && o.cash) return true;
  return null;
}

/** 0 = no problems; higher = worse. Smoothed, time-weighted share of failed orders plus the long-offline penalty. */
export function problemScore(s: RestaurantSignals | undefined, now: Date): number {
  let bad = 0;
  let all = 0;
  for (const o of s?.outcomes ?? []) {
    const p = isProblem(o);
    if (p === null) continue;
    const w = 0.5 ** (Math.max(0, now.getTime() - o.at.getTime()) / DAY_MS / HALF_LIFE_DAYS);
    all += w;
    if (p) bad += w;
  }
  const rate = (PRIOR_WEIGHT * PRIOR_RATE + bad) / (PRIOR_WEIGHT + all);
  // Never signed in = unknown, not offline.
  const offH = s?.lastSeenAt ? (now.getTime() - s.lastSeenAt.getTime()) / 3_600_000 : 0;
  const offline = OFFLINE_MAX * Math.min(1, Math.max(0, (offH - OFFLINE_FROM_H) / (OFFLINE_FULL_H - OFFLINE_FROM_H)));
  // Two decimals: a few seconds between two orders must not decide who stands higher; real ties go by name.
  return Math.round((rate + offline) * 100) / 100;
}

/** Pure. A newly sorted array; equal scores fall back to the name. */
export function orderRestaurants<T extends { id: string; slug: string; name: string }>(
  items: readonly T[], signals: ReadonlyMap<string, RestaurantSignals>, now: Date, prefs: OrderPrefs = DEFAULT_ORDER_PREFS,
): T[] {
  return items
    .map(item => {
      const first = prefs.first.indexOf(item.slug);
      const last = prefs.last.indexOf(item.slug);
      const group = first >= 0 ? 0 : last >= 0 ? 2 : 1;
      const rank = group === 0 ? first : group === 2 ? last : problemScore(signals.get(item.id), now) - (prefs.boost[item.slug] ?? 0);
      return { item, group, rank };
    })
    .sort((a, b) => a.group - b.group || a.rank - b.rank || a.item.name.localeCompare(b.item.name))
    .map(x => x.item);
}
