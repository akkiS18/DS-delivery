import { ORDER_REPLACED, UNPAID_CANCELLED } from '../orders/cancel-event.js';

/** Pure order close-reason formatter (zero DB imports) shared between admin-today and admin-reports. */

/** Reasons as the restaurant/customer apps send them; anything unknown is shown as is. */
export const CLOSE_REASON_LABELS: Record<string, string> = {
  UNAVAILABLE: 'mahsulot tugagan',
  PRICE_CHANGED: 'narx özgargan',
  CLOSED: 'restoran yopiq',
  OTHER: 'boşqa sabab',
  RESTAURANT_OUT_OF_STOCK: 'restoran: mahsulot tugagan',
  RESTAURANT_CANNOT_FULFIL: 'restoran: bajara olmaydi',
  RESTAURANT_CLOSED: 'restoran yopiq',
  RESTAURANT_OTHER: 'restoran: boşqa sabab',
  CUSTOMER_UNPAID: 'mijoz özi, tölamasdan',
  REFUND_APPROVED: 'mijoz sörovi, pul qaytariladi',
};

/** What the customer answered to "Nega bekor qilyapsiz?" (refunds/workflow.ts UNPAID_REASONS). */
const CUSTOMER_ANSWER: Record<string, string> = {
  CARD_PROBLEM: 'karta bilan tölay olmadi',
  COURIER_PRICE: 'kuryer narxi qimmat',
  RESTAURANT_SILENT: 'restoran javob bermadi',
  CHANGE_DISHES: 'boşqa taom tanlamoqçi',
  CHANGED_MIND: 'fikri özgardi',
  OTHER: 'boşqa sabab',
};
const REPLACED_BY: Record<string, string> = { CASH: 'naqd tölovga ötdi, yangi buyurtma oçildi', PICKUP: 'özi olib ketadigan böldi, yangi buyurtma oçildi' };

/** The customer's answer from the order's events; null = not asked (an older app) or skipped. */
export function customerAnswer(events: ReadonlyArray<{ action: string; details?: unknown }> | undefined): { code: string; text: string } | null {
  const e = events?.find(x => x.action === UNPAID_CANCELLED || x.action === ORDER_REPLACED);
  const d = (e?.details ?? {}) as { reasonCode?: string; note?: string; replacedBy?: string };
  if (d.replacedBy && REPLACED_BY[d.replacedBy]) return { code: `REPLACED_${d.replacedBy}`, text: REPLACED_BY[d.replacedBy]! };
  if (!d.reasonCode) return null;
  const text = CUSTOMER_ANSWER[d.reasonCode] ?? d.reasonCode;
  return { code: d.reasonCode, text: d.note ? `${text}: «${d.note}»` : text };
}

export const reasonText = (r: string | null | undefined): string => (r ? ` (${CLOSE_REASON_LABELS[r] ?? r})` : '');

/** One line for the card of a closed order. */
export function closeReasonOf(o: { status: string; rejectReason: string | null; cancelReason: string | null; /** With `details`, when the customer's own answer should be shown. */ events?: ReadonlyArray<{ action: string; details?: unknown }> }): string | null {
  const why = (r: string | null) => (r ? `: ${CLOSE_REASON_LABELS[r] ?? r}` : '');
  switch (o.status) {
    case 'RESTAURANT_REJECTED': return `Restoran rad etdi${why(o.rejectReason)}`;
    case 'RESTAURANT_EXPIRED': return 'Restoran vaqtida javob bermadi';
    case 'PAYMENT_EXPIRED': return 'Tölov vaqtida kelmadi';
    case 'CUSTOMER_CANCELLED': return `Mijoz bekor qildi${why(o.cancelReason)}`;
    case 'CANCELLED': {
      const answer = o.cancelReason === 'CUSTOMER_UNPAID' ? customerAnswer(o.events) : null;
      return `Bekor qilindi${why(o.cancelReason)}${answer ? ` (${answer.text})` : ''}`;
    }
    case 'FAILED': return 'Buyurtma bajarilmadi';
    default: return null;
  }
}
