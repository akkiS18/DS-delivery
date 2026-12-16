import { db } from '../../lib/db.js';
import { isSupportAdmin } from './service.js';

export type DeleteMessageResult = { result: 'DONE' } | { result: 'DUPLICATE' } | { result: 'NOT_FOUND' } | { result: 'NOT_ADMIN_MESSAGE' };

/**
 * An administrator takes back a message written to a customer (owner decision 2026-12-16). The row is kept for the audit trail
 * (deletedAt, deletedBy, a MESSAGE_DELETED event); the customer's app chats stop showing it, an unsent one is never pinged, and
 * the support worker takes back a Telegram ping that has nothing left to announce (support-ping.ts). Only DS messages can be deleted,
 * never what the customer wrote. A second tap returns DUPLICATE and changes nothing.
 */
export async function deleteAdminMessage(input: { actorTelegramId: string; ticketId: string; messageId: string }): Promise<DeleteMessageResult> {
  if (!isSupportAdmin(input.actorTelegramId)) throw new Error('ADMIN_RUXSAT_YOQ');
  return db.$transaction(async tx => {
    const m = await tx.supportTicketMessage.findFirst({
      where: { id: input.messageId, ticketId: input.ticketId },
      select: { id: true, senderType: true, deletedAt: true, deliveredAt: true, ticket: { select: { status: true } } },
    });
    if (!m) return { result: 'NOT_FOUND' } as const;
    if (m.senderType !== 'ADMIN') return { result: 'NOT_ADMIN_MESSAGE' } as const;
    const now = new Date();
    const moved = await tx.supportTicketMessage.updateMany({
      where: { id: m.id, deletedAt: null },
      // Not yet handed to the worker: mark it handled so no ping ever goes out for it.
      data: { deletedAt: now, deletedBy: input.actorTelegramId, ...(m.deliveredAt ? {} : { deliveredAt: now }) },
    });
    if (moved.count !== 1) return { result: 'DUPLICATE' } as const;
    await tx.supportTicketEvent.create({
      data: { ticketId: input.ticketId, actorTelegramId: input.actorTelegramId, actorType: 'ADMIN', action: 'MESSAGE_DELETED',
        fromStatus: m.ticket.status, toStatus: m.ticket.status, details: { messageId: m.id } },
    });
    return { result: 'DONE' } as const;
  });
}
