import { db } from '../../lib/db.js';

/** What the "Pul" screens of DS Admin show next to a restaurant: whom to call, and which of the restaurant's own cards the transfer goes to. */
export interface RestaurantContact {
  phone: string | null;
  /** Last four digits of the restaurant's approved, active, real cards, newest first. Their full number is never sent. */
  cardsLast4: string[];
  /** The card an administrator attached for transfers, in full: it is copied into the bank app. Only behind an admin session. */
  payoutCard: string | null;
}

export const NO_CONTACT: RestaurantContact = { phone: null, cardsLast4: [], payoutCard: null };

export async function restaurantContacts(ids: string[]): Promise<Map<string, RestaurantContact>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const rows = await db.restaurant.findMany({
    where: { id: { in: unique } },
    select: {
      id: true, pickupPhone: true, payoutCard: { select: { number: true } },
      cards: { where: { isTest: false, active: true, approvalStatus: 'APPROVED' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 5, select: { last4: true } },
    },
  });
  return new Map(rows.map(r => [r.id, { phone: r.pickupPhone, cardsLast4: r.cards.map(c => c.last4), payoutCard: r.payoutCard?.number ?? null }]));
}
