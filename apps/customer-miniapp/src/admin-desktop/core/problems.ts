import { OFFLINE } from './road';
import type { NewsItem, Order, Problem } from './types';

/** Problems about ONE running order stand on that order, never on a row of their own (owner decision 2026-12-12). Same rules as OrderProblems.kt. */
const ORDER_KINDS = new Set(['CASH_UNACCEPTED', 'PAYMENT_UNVERIFIED', 'ORDER_UNSEEN', 'TAXI_NEEDS_HELP', 'READY_NO_TAXI', 'PICKUP_WAITING', 'NOT_DELIVERED', 'SHORTAGE_NO_ANSWER']);
const RANK: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2 };

export interface Merged { byOrder: Map<string, Problem[]>; rest: Problem[] }

/** An item whose order is not on the screen is never lost: it stays in `rest`. */
export function mergeProblems(active: Order[], items: Problem[]): Merged {
  const byOrder = new Map<string, Problem[]>();
  const rest: Problem[] = [];
  const codes = new Set(active.map(o => o.code));
  for (const p of items) {
    const targets = ORDER_KINDS.has(p.kind) ? (p.orderCode && codes.has(p.orderCode) ? [p.orderCode] : [])
      : p.kind === OFFLINE ? active.filter(o => p.restaurant && o.restaurantId === p.restaurant.id && !o.accepted).map(o => o.code) : [];
    if (!targets.length) rest.push(p);
    for (const c of targets) byOrder.set(c, [...(byOrder.get(c) ?? []), p]);
  }
  for (const list of byOrder.values()) list.sort((a, b) => Number(a.kind === OFFLINE) - Number(b.kind === OFFLINE) || (RANK[a.severity] ?? 9) - (RANK[b.severity] ?? 9));
  return { byOrder, rest };
}

/** Urgent = a problem nobody has said "Kördim" to. Both groups: the one that waits longest first, by the same time that stands on its row. */
export function splitOrders(active: Order[], merged: Merged): { urgent: Order[]; running: Order[] } {
  const open = (o: Order): Problem | undefined => (merged.byOrder.get(o.code) ?? []).find(p => !p.acked);
  const step = (o: Order): string => o.track.find(t => t.state === 'CURRENT')?.at ?? o.createdAt;
  return {
    urgent: active.filter(open).sort((a, b) => (open(b)!.ageSeconds ?? 0) - (open(a)!.ageSeconds ?? 0) || a.createdAt.localeCompare(b.createdAt)),
    running: active.filter(o => !open(o)).sort((a, b) => step(a).localeCompare(step(b))),
  };
}

/** Seconds of a problem now: the age the server counted, plus the time since its answer came. */
export const ageNow = (p: Problem, fetchedAt: number, now: number): number | null => (p.ageSeconds === null ? null : p.ageSeconds + Math.max(0, Math.floor((now - fetchedAt) / 1000)));

/** One card at the side of the screen. red = stays until it is pressed or the problem is gone; the others leave by themselves. */
export interface Notice { key: string; red: boolean; icon: 'bell' | 'chat' | 'warn' | 'phone' | 'x'; title: string; detail: string; orderCode: string | null; /** The conversation it is about: the administrator lands in it, not on the order. */ chat?: { kind: 'TICKET' | 'SHOP'; id: string } | null; until: number | null }
export const NOTICE_MS = 8000;

const NEWS_ICON: Record<string, Notice['icon']> = { TICKET_NEW: 'chat', TICKET_MESSAGE: 'chat', RESTAURANT_MESSAGE: 'chat', RESTAURANT_CALL: 'phone', ORDER_CLOSED: 'x' };

/**
 * What appears at the side (owner decision 2026-12-30: no sound). A news line is shown once per computer, also across restarts; a problem once per episode:
 * after "Kördim" runs out and it is still open, the server raises it again and so do we.
 */
export class NoticeBoard {
  private seenNews: Set<string> | null;
  private raised: Set<string> | null = null;
  private notices: Notice[] = [];

  /** [seen] = keys this computer has already shown; null = first sign-in, the past half hour is not new to somebody who has just come. */
  constructor(seen: string[] | null, private readonly remember: (keys: string[]) => void) { this.seenNews = seen ? new Set(seen) : null; }

  update(items: Problem[], news: NewsItem[], now: number): Notice[] {
    const open = items.filter(p => p.alarm || p.notify);
    const first = this.raised === null;
    const fresh = open.filter(p => !this.raised?.has(p.key) && (p.alarm || !first));
    this.raised = new Set(open.map(p => p.key));

    const before = this.seenNews;
    const keys = news.map(n => n.key);
    if (!before || keys.length !== before.size || keys.some(k => !before.has(k))) { this.seenNews = new Set(keys); this.remember(keys); }
    const lines = before ? news.filter(n => !before.has(n.key)) : [];

    this.notices = this.notices.filter(n => (n.red ? this.raised!.has(n.key) : n.until === null || n.until > now));
    this.notices.push(
      ...fresh.map((p): Notice => ({ key: p.key, red: p.alarm, icon: 'warn', title: p.title, detail: [p.restaurant?.name, p.detail].filter(Boolean).join(' · '), orderCode: p.orderCode, until: p.alarm ? null : now + NOTICE_MS })),
      ...lines.map((n): Notice => ({ key: n.key, red: false, icon: NEWS_ICON[n.kind] ?? 'bell', title: n.title, detail: n.detail, orderCode: n.orderCode, chat: n.ticketId ? { kind: 'TICKET', id: n.ticketId } : n.chatId ? { kind: 'SHOP', id: n.chatId } : null, until: now + NOTICE_MS })),
    );
    return this.current(now);
  }

  current(now: number): Notice[] {
    this.notices = this.notices.filter(n => n.until === null || n.until > now);
    // The red ones are never pushed out by a wave of ordinary ones.
    return [...this.notices.filter(n => n.red), ...this.notices.filter(n => !n.red).slice(-4)].slice(0, 4);
  }

  dismiss(key: string): void { this.notices = this.notices.filter(n => n.key !== key); }
}
