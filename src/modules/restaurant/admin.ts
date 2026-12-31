import { db } from '../../lib/db.js';
import { closedUntil } from '../restaurant-operations/pause.js';
import { isSupportAdmin } from '../support/service.js';

/**
 * Stage 8C: platform-administrator control of a restaurant's participation (Telegram /restaurants, no admin APK in the pilot).
 * Suspending stops new checkouts (the quote/checkout rule already refuses an inactive restaurant), blocks login and signs out every
 * open session. Existing orders are untouched. Every change is recorded in the append-only AdminAuditEvent.
 */
export interface AdminRestaurantRow {
  id: string; slug: string; name: string; isActive: boolean; isPaused: boolean; staffLinked: boolean; hasPassword: boolean; hasFinancePin: boolean; enabledCards: number; pendingCards: number;
  /** The restaurant's own phone and pick-up address (DS Admin shows them with a call button; edited with updateRestaurantContactByAdmin). */
  phone: string | null; address: string | null;
  /** A second phone, for the administrator only. */
  phone2: string | null;
  /** With isPaused: when it opens again by itself (null = until somebody switches it on) and why the administrator closed it. */
  pausedUntil: Date | null; pauseReason: string | null;
}

export async function listRestaurantsForAdmin(): Promise<AdminRestaurantRow[]> {
  const rows = await db.restaurant.findMany({
    orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 50,
    select: {
      id: true, slug: true, name: true, isActive: true, isPaused: true, pausedUntil: true, pauseReason: true, pickupPhone: true, pickupPhone2: true, pickupAddress: true, staffTelegramUserId: true, credential: { select: { restaurantId: true } }, financePin: { select: { id: true } },
      cards: { where: { isTest: false }, select: { active: true, approvalStatus: true } },
    },
  });
  return rows.map(r => ({
    id: r.id, slug: r.slug, name: r.name, isActive: r.isActive, isPaused: r.isPaused, staffLinked: r.staffTelegramUserId !== null, hasPassword: r.credential !== null, hasFinancePin: r.financePin !== null,
    enabledCards: r.cards.filter(c => c.active).length, pendingCards: r.cards.filter(c => c.approvalStatus === 'PENDING').length,
    phone: r.pickupPhone, phone2: r.pickupPhone2, address: r.pickupAddress,
    pausedUntil: r.isPaused ? r.pausedUntil : null, pauseReason: r.isPaused ? r.pauseReason : null,
  }));
}

export type SetActiveResult = { result: 'CHANGED' | 'UNCHANGED' | 'NOT_FOUND'; signedOut?: number };

export async function setRestaurantActive(input: { restaurantId: string; active: boolean; adminId: string }, now = new Date()): Promise<SetActiveResult> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  return db.$transaction(async tx => {
    const r = await tx.restaurant.findUnique({ where: { id: input.restaurantId }, select: { id: true } });
    if (!r) return { result: 'NOT_FOUND' } as const;
    const { count } = await tx.restaurant.updateMany({ where: { id: r.id, isActive: !input.active }, data: { isActive: input.active } });
    if (count !== 1) return { result: 'UNCHANGED' } as const;
    let signedOut = 0;
    if (!input.active) {
      signedOut = (await tx.restaurantSession.updateMany({ where: { restaurantId: r.id, revokedAt: null }, data: { revokedAt: now } })).count;
    }
    await tx.adminAuditEvent.create({ data: {
      actorId: input.adminId, action: input.active ? 'RESTAURANT_RESUMED' : 'RESTAURANT_SUSPENDED', targetType: 'Restaurant', targetId: r.id, details: { signedOut },
    } });
    return { result: 'CHANGED', signedOut } as const;
  });
}

export const PAUSE_REASONS = ['HOLIDAY', 'REPAIR', 'OTHER'] as const;
export type PauseReason = typeof PAUSE_REASONS[number];
export type PauseByAdmin = { paused: false } | { paused: true; reason: PauseReason; openDay?: string | null };
export type SetPausedResult = { result: 'NOT_FOUND' } | { result: 'BAD_DAY' } | { result: 'CHANGED' | 'UNCHANGED'; name: string; timezone: string; pausedUntil: Date | null; waitingOrders: number };

/**
 * "Vaqtincha yopish" (owner request 2026-12-31, e.g. closed for New Year): the administrator closes a restaurant until a chosen day, or until
 * somebody opens it, and can open it again. It is the restaurant's own pause (isPaused / pausedUntil), so every checkout already refuses it,
 * it opens by itself, and unlike suspending nobody is signed out. Orders already accepted are untouched. The restaurant may open earlier itself.
 */
export async function setRestaurantPausedByAdmin(input: { restaurantId: string; adminId: string } & PauseByAdmin, now = new Date()): Promise<SetPausedResult> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Restaurant" WHERE "id" = ${input.restaurantId} FOR UPDATE`; // two taps make one change
    const r = await tx.restaurant.findUnique({ where: { id: input.restaurantId }, select: { id: true, name: true, isPaused: true, pausedUntil: true, pauseReason: true, workingHours: true, timezone: true } });
    if (!r) return { result: 'NOT_FOUND' } as const;
    const until = input.paused && input.openDay ? closedUntil(r, input.openDay, now) : null;
    if (until === undefined) return { result: 'BAD_DAY' } as const;
    const reason = input.paused ? input.reason : null;
    // Not yet accepted orders cannot be accepted while it is closed (acceptance.ts): the administrator is told how many there are.
    const waitingOrders = input.paused ? await tx.order.count({ where: { restaurantId: r.id, status: 'WAITING_RESTAURANT' } }) : 0;
    const done = { name: r.name, timezone: r.timezone, pausedUntil: until, waitingOrders };
    if (r.isPaused === input.paused && (r.pausedUntil?.getTime() ?? null) === (until?.getTime() ?? null) && r.pauseReason === reason) return { result: 'UNCHANGED', ...done } as const;
    await tx.restaurant.update({ where: { id: r.id }, data: { isPaused: input.paused, pausedUntil: until, pauseReason: reason } });
    await tx.adminAuditEvent.create({ data: {
      actorId: input.adminId, action: input.paused ? 'RESTAURANT_CLOSED' : 'RESTAURANT_OPENED', targetType: 'Restaurant', targetId: r.id,
      details: { reason, until: until?.toISOString() ?? null, before: { isPaused: r.isPaused, until: r.pausedUntil?.toISOString() ?? null, reason: r.pauseReason } },
    } });
    return { result: 'CHANGED', ...done } as const;
  });
}
