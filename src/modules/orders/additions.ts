import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { isSupportAdmin } from '../support/service.js';

/** Small shared pieces of "dishes added to an open order" (add-to-open.ts) that other services need; no imports from them, so there are no import cycles. */
type Tx = Prisma.TransactionClient | typeof db;

export const ADD_TO_OPEN_KEY = 'order_add_to_open';

/** Off unless an administrator switched it on (/birga). A missing row means OFF: every checkout is an order of its own, as before. */
export async function addToOpenEnabled(tx: Tx = db): Promise<boolean> {
  return (await tx.platformSetting.findUnique({ where: { key: ADD_TO_OPEN_KEY }, select: { value: true } }))?.value === 'true';
}

export async function setAddToOpen(input: { adminId: string; enabled: boolean }): Promise<'CHANGED' | 'UNCHANGED'> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  return db.$transaction(async tx => {
    const before = await addToOpenEnabled(tx);
    if (before === input.enabled) return 'UNCHANGED' as const;
    const value = input.enabled ? 'true' : 'false';
    await tx.platformSetting.upsert({ where: { key: ADD_TO_OPEN_KEY }, create: { key: ADD_TO_OPEN_KEY, value, updatedBy: input.adminId }, update: { value, updatedBy: input.adminId } });
    await tx.adminAuditEvent.create({ data: {
      actorId: input.adminId, action: input.enabled ? 'ADD_TO_OPEN_ENABLED' : 'ADD_TO_OPEN_DISABLED', targetType: 'PlatformSetting', targetId: ADD_TO_OPEN_KEY, details: { previous: before },
    } });
    return 'CHANGED' as const;
  });
}

/** The restaurant app asks for its orders every 5 seconds: a tap sooner than this after an addition was made on a screen that did not show it yet. */
export const ADDITION_SEEN_MS = 6_000;

/** Dishes the kitchen has not said "Qabul qildim" to. `since` = only the ones added after that moment. */
export const additionWaiting = async (tx: Tx, orderId: string, since?: Date): Promise<boolean> =>
  (await tx.orderAddition.count({ where: { orderId, acknowledgedAt: null, ...(since ? { createdAt: { gt: since } } : {}) } })) > 0;

export const acknowledgeAdditions = (tx: Tx, orderId: string, now: Date) =>
  tx.orderAddition.updateMany({ where: { orderId, acknowledgedAt: null }, data: { acknowledgedAt: now } });

/** How the kitchen sees the line. The mark is part of the name, so the apps that are already installed show it: the first dishes must not be cooked twice. */
export const kitchenName = (name: string, addition: { acknowledgedAt: Date | null } | null | undefined): string =>
  (!addition ? name : addition.acknowledgedAt ? `➕ ${name}` : `➕ QO‘SHILDI: ${name}`);

/** A push / notice is sent once per order; after an addition the order is news again. No additions = the key it always had. */
export const additionKeyPart = (additions: number): string[] => (additions > 0 ? [`+${additions}`] : []);
