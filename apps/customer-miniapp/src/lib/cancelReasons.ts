import { T } from '../i18n';
import type { OrderView } from './types';

/** Why an unpaid order is given up. The codes are the server's (UNPAID_REASONS); statistics only. */
export type CancelReason = 'CARD_PROBLEM' | 'COURIER_PRICE' | 'RESTAURANT_SILENT' | 'CHANGE_DISHES' | 'CHANGED_MIND' | 'OTHER';
/** null = cancelled without an answer. */
export type CancelAnswer = { reasonCode: CancelReason; note?: string } | null;
/** What the server can do instead of cancelling, right now; null = not possible. */
export interface CancelOffers { cash: { dueSom: number } | null; pickup: { saveSom: number } | null }

/** The answers that make sense for this order: a cash order has no card trouble, a card order is not waiting for the restaurant, a pickup has no courier. */
export function cancelReasons(o: Pick<OrderView, 'payment' | 'deliveryMode'>): Array<{ code: CancelReason; label: string }> {
  const cash = o.payment?.method === 'CASH';
  return [
    ...(cash ? [] : [{ code: 'CARD_PROBLEM' as const, label: T('Karta bilan to‘lay olmadim') }]),
    ...(o.deliveryMode === 'PICKUP' || o.deliveryMode === 'SELF' ? [] : [{ code: 'COURIER_PRICE' as const, label: T('Kuryer narxi qimmat') }]),
    ...(cash ? [{ code: 'RESTAURANT_SILENT' as const, label: T('Restoran javob bermayapti') }] : []),
    { code: 'CHANGE_DISHES', label: T('Boshqa taom tanlamoqchiman') },
    { code: 'CHANGED_MIND', label: T('Fikrim o‘zgardi') },
    { code: 'OTHER', label: T('Boshqa sabab') },
  ];
}
