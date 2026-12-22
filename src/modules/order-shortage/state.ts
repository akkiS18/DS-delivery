import type { Prisma } from '@prisma/client';
import type { ChangePlan } from './plan.js';

/** Small shared pieces of "Bitta taom tugagan" that other order services need; no imports from them, so there are no import cycles. */
export const OPEN_SHORTAGE = ['ASKED', 'PAYING'] as const;
export const OPEN_SHORTAGE_WHERE = { status: { in: [...OPEN_SHORTAGE] } } satisfies Prisma.OrderShortageWhereInput;

type Tx = Prisma.TransactionClient;

/** The money moved by answered shortages of a CARD order: given back (partial refunds), paid extra, and how the platform fee changed. A cash order has none. */
export async function shortageMoney(tx: Tx, orderId: string): Promise<{ refundSom: number; extraSom: number; feeDeltaSom: number }> {
  const r = await tx.orderShortage.aggregate({ where: { orderId, status: 'KEPT' }, _sum: { refundSom: true, extraSom: true, feeDeltaSom: true } });
  return { refundSom: r._sum.refundSom ?? 0, extraSom: r._sum.extraSom ?? 0, feeDeltaSom: r._sum.feeDeltaSom ?? 0 };
}

export const shortageOpen = async (tx: Tx, orderId: string): Promise<boolean> => (await tx.orderShortage.count({ where: { orderId, ...OPEN_SHORTAGE_WHERE } })) > 0;

/**
 * The order is being cancelled in this transaction (its row is locked): an open question is closed with it. False = not now: the customer is paying the
 * difference at this moment, and money that arrives for a cancelled order would be nobody's.
 */
export async function closeShortageForCancel(tx: Tx, orderId: string, by: { customer: boolean; label: string }, now: Date): Promise<boolean> {
  if (await tx.orderShortage.count({ where: { orderId, status: 'PAYING' } })) return false;
  const { count } = await tx.orderShortage.updateMany({
    where: { orderId, status: 'ASKED' },
    data: { status: by.customer ? 'CANCELLED' : 'VOID', answeredBy: by.label, answeredAt: now },
  });
  // The customer's cancel is the answer to a question: without an open question (somebody else answered first) nothing is cancelled.
  return count > 0 || !by.customer;
}

export interface MissingItem { itemId: string; productId: string | null; name: string; quantity: number }

/** What the order costs now: the frozen total, minus what was given back, plus what was paid extra. */
export const effectiveTotalSom = (o: { totalSom: number; shortages?: Array<{ status: string; refundSom: number; extraSom: number }> }): number =>
  (o.shortages ?? []).reduce((s, x) => (x.status === 'KEPT' ? s - x.refundSom + x.extraSom : s), o.totalSom);

const missingOf = (v: Prisma.JsonValue): MissingItem[] => v as unknown as MissingItem[];

/** Joined into the order views: the newest question decides what the screens say, all of them decide the total. */
export const shortageSelect = {
  orderBy: { askedAt: 'desc' as const },
  select: {
    id: true, status: true, missing: true, askedAt: true, answerBy: true, oldTotalSom: true, newTotalSom: true, refundSom: true, extraSom: true, feeDeltaSom: true, draft: true, restaurantSeenAt: true,
    refundRequest: { select: { status: true } },
  },
} satisfies Prisma.Order$shortagesArgs;
type ViewRow = Prisma.OrderShortageGetPayload<{ select: (typeof shortageSelect)['select'] }>;

export function shortageView(rows: ViewRow[]) {
  const s = rows.find(r => r.status !== 'VOID');
  if (!s) return null;
  const draft = s.draft as unknown as ChangePlan | null;
  return {
    state: s.status as 'ASKED' | 'PAYING' | 'KEPT' | 'CANCELLED',
    missing: missingOf(s.missing).map(m => ({ itemId: m.itemId, name: m.name, quantity: m.quantity })),
    added: draft?.added ?? [], askedAt: s.askedAt.toISOString(), answerBy: s.answerBy.toISOString(),
    oldTotalSom: s.oldTotalSom, newTotalSom: s.newTotalSom, refundSom: s.refundSom, extraSom: s.extraSom, refundStatus: s.refundRequest?.status ?? null, seen: s.restaurantSeenAt !== null,
  };
}
