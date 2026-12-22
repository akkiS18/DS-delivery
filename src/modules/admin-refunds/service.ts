import { db } from '../../lib/db.js';
import { isPlatformHeld } from '../refunds/workflow.js';

/**
 * DS Admin app, A4c: refunds. The restaurant only agrees or refuses; since the owner decision of 2026-11-22 the administrator sends EVERY refund and types
 * the bank reference (adminMarkRefundSent). byPlatform tells whether the money was on the platform card; otherwise the restaurant had it, and that amount
 * is held back from the restaurant. The administrator can also confirm with a written note (adminConfirmRefund).
 */
export const OPEN_STATUSES = ['REQUESTED', 'APPROVED', 'SENT', 'DISPUTED'] as const;
const RECENT_DAYS = 14;

const REASON_LABEL: Record<string, string> = {
  CHANGED_MIND: 'Fikrim o‘zgardi', TOO_SLOW: 'Juda kech bo‘lyapti', WRONG_ORDER: 'Noto‘g‘ri buyurtma', OTHER: 'Boshqa sabab',
  OUT_OF_STOCK: 'Mahsulot tugagan', CANNOT_FULFIL: 'Bajara olmaymiz', CLOSED: 'Restoran yopiq',
  MONEY_NOT_RECEIVED: 'Pul kelmagan', ALREADY_PREPARED: 'Allaqachon tayyorlangan', POLICY: 'Qoida bo‘yicha',
};
export const reasonLabel = (code: string | null): string | null => (code ? REASON_LABEL[code] ?? code : null);

export interface RefundRow {
  id: string; number: number; orderCode: string; restaurantName: string; status: string; kind: string;
  reason: string | null; paidSom: number; approvedSom: number | null; requestedAt: string; lastAt: string;
  /** The administrator may confirm it (the customer is the normal confirmer; an administrator steps in after checking independently). */
  canConfirm: boolean;
  /** The customer paid onto a platform card: the money is the platform's, so the administrator (not the restaurant) refunds it. */
  byPlatform: boolean;
  /** The administrator should now send the refund and type the bank reference (approved, or disputed after a first send). */
  canSend: boolean;
  restaurantPhone: string | null; customerName: string | null; customerPhone: string | null;
  decidedAt: string | null; sentAt: string | null; confirmedAt: string | null;
}

const rowSelect = {
  id: true, number: true, status: true, kind: true, reasonCode: true, paidAmountTiyin: true, approvedAmountTiyin: true,
  requestedAt: true, decidedAt: true, sentAt: true, disputedAt: true, confirmedAt: true,
  order: { select: { code: true, restaurant: { select: { name: true, pickupPhone: true } }, customer: { select: { displayName: true, phone: true } } } },
  payment: { select: { method: true, card: { select: { restaurantId: true } } } },
} as const;

type RowSource = {
  id: string; number: number; status: string; kind: string; reasonCode: string; paidAmountTiyin: bigint; approvedAmountTiyin: bigint | null;
  requestedAt: Date; decidedAt: Date | null; sentAt: Date | null; disputedAt: Date | null; confirmedAt: Date | null;
  order: { code: string; restaurant: { name: string; pickupPhone: string | null }; customer: { displayName: string | null; phone: string | null } };
  payment: { method: string; card: { restaurantId: string | null } | null };
};

const som = (tiyin: bigint): number => Number(tiyin / 100n);

/** Pure: one list row. `lastAt` is the newest thing that happened to the request. */
export function toRow(r: RowSource): RefundRow {
  const stamps = [r.requestedAt, r.decidedAt, r.sentAt, r.disputedAt, r.confirmedAt].filter((d): d is Date => d !== null);
  const last = stamps.reduce((a, b) => (b.getTime() > a.getTime() ? b : a));
  return {
    id: r.id, number: r.number, orderCode: r.order.code, restaurantName: r.order.restaurant.name, status: r.status, kind: r.kind,
    reason: r.kind === 'PARTIAL' ? 'Taom tugagan, buyurtma farqi' : reasonLabel(r.reasonCode), paidSom: som(r.paidAmountTiyin), approvedSom: r.approvedAmountTiyin === null ? null : som(r.approvedAmountTiyin),
    requestedAt: r.requestedAt.toISOString(), lastAt: last.toISOString(), canConfirm: r.status === 'SENT' || r.status === 'DISPUTED',
    byPlatform: isPlatformHeld(r.payment), canSend: r.status === 'APPROVED' || r.status === 'DISPUTED',
    restaurantPhone: r.order.restaurant.pickupPhone, customerName: r.order.customer.displayName, customerPhone: r.order.customer.phone,
    decidedAt: r.decidedAt?.toISOString() ?? null, sentAt: r.sentAt?.toISOString() ?? null, confirmedAt: r.confirmedAt?.toISOString() ?? null,
  };
}

export async function listRefunds(): Promise<{ open: RefundRow[]; recent: RefundRow[] }> {
  const since = new Date(Date.now() - RECENT_DAYS * 86_400_000);
  const [open, recent] = await Promise.all([
    db.refundRequest.findMany({ where: { status: { in: [...OPEN_STATUSES] } }, orderBy: { requestedAt: 'asc' }, take: 60, select: rowSelect }),
    db.refundRequest.findMany({ where: { status: { in: ['REJECTED', 'CONFIRMED'] }, requestedAt: { gte: since } }, orderBy: { requestedAt: 'desc' }, take: 30, select: rowSelect }),
  ]);
  return { open: open.map(toRow), recent: recent.map(toRow) };
}

export interface RefundDetail extends RefundRow {
  rejectReason: string | null; confirmNote: string | null; confirmedByType: string | null; hasReceipt: boolean;
  /** For "write to the customer": the customer also gets it in Telegram, and the order's open conversation, if there is one. */
  customerOnTelegram: boolean; openTicketId: string | null;
  events: Array<{ at: string; actor: string; action: string; from: string | null; to: string | null }>;
}

export async function refundDetail(id: string): Promise<RefundDetail | null> {
  const r = await db.refundRequest.findUnique({
    where: { id },
    select: {
      ...rowSelect, rejectReason: true, confirmNote: true, confirmedByType: true, receiptKey: true, bankReference: true,
      order: {
        select: {
          ...rowSelect.order.select, customer: { select: { displayName: true, phone: true, telegramUserId: true } },
          supportTickets: { where: { status: { in: ['OPEN', 'IN_PROGRESS'] } }, take: 1, select: { id: true } },
        },
      },
      events: { orderBy: { createdAt: 'asc' }, take: 100, select: { createdAt: true, actorType: true, action: true, fromStatus: true, toStatus: true } },
    },
  });
  if (!r) return null;
  return {
    ...toRow(r), rejectReason: reasonLabel(r.rejectReason), confirmNote: r.confirmNote, confirmedByType: r.confirmedByType,
    hasReceipt: r.receiptKey !== null || r.bankReference !== null,
    customerOnTelegram: r.order.customer.telegramUserId !== null, openTicketId: r.order.supportTickets[0]?.id ?? null,
    events: r.events.map(e => ({ at: e.createdAt.toISOString(), actor: e.actorType, action: e.action, from: e.fromStatus, to: e.toStatus })),
  };
}
