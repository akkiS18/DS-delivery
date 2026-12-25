/** The audit events of an unpaid order the customer closed (no imports: shared by the refund service, the views and the pure admin formatters). */

/** Given up. details: { paymentStatus, reasonCode?, note? } */
export const UNPAID_CANCELLED = 'CANCEL_UNPAID';
/** Not given up: the same dishes went on in a new order (orders/replace.ts). details: the same plus { replacedBy: 'CASH' | 'PICKUP' } */
export const ORDER_REPLACED = 'ORDER_REPLACED';

export const CANCEL_NOTE_MAX = 200;

/** The customer's own words, one line, with anything that looks like a card number hidden: this text is shown to people who must not see one. */
export function cleanCancelNote(note: string | null | undefined): string | null {
  const text = (note ?? '').replace(/\s+/g, ' ').replace(/\d(?:[ -]?\d){12,18}/g, '***').trim().slice(0, CANCEL_NOTE_MAX);
  return text || null;
}
