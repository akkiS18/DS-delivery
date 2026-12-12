import { db } from '../../lib/db.js';
import { isSupportAdmin } from '../support/service.js';
import { cardNumberSchema } from '../restaurant-cards/service.js';

/**
 * The card an administrator transfers a restaurant's money to (owner request 2026-12-12). Only a note for the administrators' own bank transfers:
 * customers never pay to it, the payment engine does not know it, and the restaurant is not shown it.
 */
export type SetPayoutCardResult =
  | { result: 'SET' | 'SAME'; name: string; number: string; last4: string } | { result: 'CARD_NUMBER_INVALID' } | { result: 'NOT_FOUND' };

export async function setPayoutCard(input: { adminId: string; restaurantId: string; number: string }): Promise<SetPayoutCardResult> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const parsed = cardNumberSchema.safeParse(input.number);
  if (!parsed.success) return { result: 'CARD_NUMBER_INVALID' };
  const number = parsed.data;
  const last4 = number.slice(-4);
  return db.$transaction(async tx => {
    // the lock makes two phones saving at once one after the other, so the audit trail always names the real previous card
    const [r] = await tx.$queryRaw<{ name: string }[]>`SELECT "name" FROM "Restaurant" WHERE "id" = ${input.restaurantId} FOR UPDATE`;
    if (!r) return { result: 'NOT_FOUND' } as const;
    const before = await tx.restaurantPayoutCard.findUnique({ where: { restaurantId: input.restaurantId } });
    if (before?.number === number) return { result: 'SAME', name: r.name, number, last4 } as const;
    await tx.restaurantPayoutCard.upsert({
      where: { restaurantId: input.restaurantId }, create: { restaurantId: input.restaurantId, number, setBy: input.adminId }, update: { number, setBy: input.adminId },
    });
    await tx.adminAuditEvent.create({ data: {
      actorId: input.adminId, action: 'PAYOUT_CARD_SET', targetType: 'Restaurant', targetId: input.restaurantId, details: { previousLast4: before?.number.slice(-4) ?? null, last4 },
    } });
    return { result: 'SET', name: r.name, number, last4 } as const;
  });
}
