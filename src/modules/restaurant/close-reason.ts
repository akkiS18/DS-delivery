/**
 * Why the RESTAURANT closed an order, as the customer is told it (owner decision 2026-12-12).
 * Two sources: Order.rejectReason (refused before accepting) and Order.cancelReason = RESTAURANT_<code> (cancelled after accepting).
 * null = not closed by the restaurant, or an old row without a reason. The code goes to the app (it translates it); the text below goes to Telegram.
 */
export type CustomerCloseReason = 'OUT_OF_STOCK' | 'PRICE_CHANGED' | 'RESTAURANT_CLOSED' | 'CANNOT_FULFIL' | 'OTHER';

const REJECTED: Record<string, CustomerCloseReason> = { UNAVAILABLE: 'OUT_OF_STOCK', PRICE_CHANGED: 'PRICE_CHANGED', CLOSED: 'RESTAURANT_CLOSED', OTHER: 'OTHER' };
const CANCELLED: Record<string, CustomerCloseReason> = {
  RESTAURANT_OUT_OF_STOCK: 'OUT_OF_STOCK', RESTAURANT_CANNOT_FULFIL: 'CANNOT_FULFIL', RESTAURANT_CLOSED: 'RESTAURANT_CLOSED', RESTAURANT_OTHER: 'OTHER',
};

export function customerCloseReason(o: { status: string; rejectReason: string | null; cancelReason: string | null }): CustomerCloseReason | null {
  if (o.status === 'RESTAURANT_REJECTED') return REJECTED[o.rejectReason ?? ''] ?? null;
  if (o.status === 'CANCELLED') return CANCELLED[o.cancelReason ?? ''] ?? null;
  return null;
}

/** "Other" tells the customer nothing, so it has no text; a raw code is never shown. */
const TEXT: Record<CustomerCloseReason, string | null> = {
  OUT_OF_STOCK: 'mahsulot tugagan', PRICE_CHANGED: 'taom narxi o‘zgargan', RESTAURANT_CLOSED: 'restoran yopiq',
  CANNOT_FULFIL: 'restoran hozir tayyorlab bera olmaydi', OTHER: null,
};

/** " Sabab: mahsulot tugagan." to append to a finished sentence, or '' when there is nothing useful to say. */
export function closeReasonNote(reason: CustomerCloseReason | null): string {
  const text = reason ? TEXT[reason] : null;
  return text ? ` Sabab: ${text}.` : '';
}

/** Cash order cancelled by the restaurant after accepting it: there is no refund, so no refund notice tells the customer. Only fresh ones are announced. */
export const CASH_CANCEL_NOTICE_MS = 30 * 60_000;
