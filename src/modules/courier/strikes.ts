import { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { isSupportAdmin } from '../support/service.js';
import {
  isBlocked,
  isStrikeKind,
  laterBlock,
  STRIKE_LABEL,
  STRIKE_WINDOW_MS,
  strikeConsequence,
  type StrikeKind,
  type StrikeLevel,
} from './watchdog-rules.js';

type Tx = Prisma.TransactionClient;
const NOTE_MAX = 300;

const requireAdmin = (adminId: string): void => { if (!isSupportAdmin(adminId)) throw new Error('ADMIN_RUXSAT_YOQ'); };
const cleanNote = (note?: string | null): string | null => {
  const t = (note ?? '').trim().replace(/\s+/g, ' ');
  if (t.length > NOTE_MAX) throw new Error('ADMIN_IZOH_NOTOGRI');
  return t || null;
};

export interface StrikeResult {
  created: boolean;
  activeStrikes: number;
  level: StrikeLevel;
  blockedUntil: Date | null;
}

/**
 * DS Kuryer K8: appends one courier strike and applies its consequence (2 in 30 days = 24 h block, 3+ = block until an admin lifts it).
 * Idempotent per (courier, delivery, kind): INSERT ... ON CONFLICT DO NOTHING, so a retried watchdog cycle or a double tap adds nothing and
 * never aborts the surrounding transaction. A block switches the courier off duty; deliveries already in his hands continue.
 * `forceBlockUntil` (used for "Kuryer yo'qoldi") blocks regardless of the count.
 */
export async function addCourierStrikeTx(tx: Tx, input: {
  courierId: string;
  deliveryId?: string | null;
  kind: StrikeKind;
  note?: string | null;
  createdBy: string;
  now: Date;
  forceBlockUntil?: Date | null;
}): Promise<StrikeResult> {
  if (!isStrikeKind(input.kind)) throw new Error('STRIKE_TURI_NOTOGRI');
  await tx.$queryRaw`SELECT "id" FROM "Courier" WHERE "id" = ${input.courierId} FOR UPDATE`;
  const id = `cks_${input.now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const deliveryId = input.deliveryId ?? null;
  const inserted = await tx.$queryRaw<Array<{ id: string }>>`
    INSERT INTO "CourierStrike" ("id", "courierId", "deliveryId", "kind", "note", "createdBy", "createdAt")
    VALUES (${id}, ${input.courierId}, ${deliveryId}, ${input.kind}, ${input.note ?? null}, ${input.createdBy}, ${input.now})
    ON CONFLICT ("courierId", "deliveryId", "kind") WHERE "deliveryId" IS NOT NULL DO NOTHING
    RETURNING "id"`;
  const created = inserted.length === 1;

  const activeStrikes = await tx.courierStrike.count({
    where: { courierId: input.courierId, revokedAt: null, createdAt: { gte: new Date(input.now.getTime() - STRIKE_WINDOW_MS) } },
  });
  const consequence = strikeConsequence(activeStrikes, input.now);
  const courier = await tx.courier.findUniqueOrThrow({ where: { id: input.courierId }, select: { blockedUntil: true } });
  let blockedUntil = courier.blockedUntil;
  if (created) {
    const target = laterBlock(consequence.blockUntil, input.forceBlockUntil ?? null);
    const next = laterBlock(courier.blockedUntil, target);
    if (next && (!courier.blockedUntil || next.getTime() !== courier.blockedUntil.getTime())) {
      blockedUntil = next;
      await tx.courier.update({
        where: { id: input.courierId },
        data: { blockedUntil: next, isOnline: false, onlineSince: null, dutyOffReason: 'BLOCKED' },
      });
    }
  }
  return { created, activeStrikes, level: consequence.level, blockedUntil };
}

/** Short Uzbek text for admin alerts: "2-ogohlantirish, 24 soatga bloklandi". */
export function strikeSummaryText(r: StrikeResult, now = new Date()): string {
  const blocked = isBlocked(r.blockedUntil, now);
  if (!blocked) return `${r.activeStrikes}-ogohlantirish (30 kunda)`;
  if (r.blockedUntil && r.blockedUntil.getUTCFullYear() >= 2100) return `${r.activeStrikes}-ogohlantirish, admin ochmaguncha bloklandi`;
  return `${r.activeStrikes}-ogohlantirish, ${r.blockedUntil!.toISOString().slice(0, 16).replace('T', ' ')} (UTC) gacha bloklandi`;
}

// ------------------------------------------------------------------------------------------------ admin side

export interface CourierStrikeRow {
  id: string;
  kind: string;
  label: string;
  note: string | null;
  deliveryId: string | null;
  orderCode: string | null;
  createdBy: string;
  createdAt: string;
  revokedAt: string | null;
  active: boolean;
}

export async function listCourierStrikes(adminId: string, courierId: string, now = new Date()): Promise<{
  strikes: CourierStrikeRow[]; activeStrikes: number; blockedUntil: string | null; blocked: boolean;
}> {
  requireAdmin(adminId);
  const courier = await db.courier.findUnique({ where: { id: courierId }, select: { blockedUntil: true } });
  if (!courier) throw new Error('KURYER_TOPILMADI');
  const rows = await db.courierStrike.findMany({
    where: { courierId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { delivery: { select: { order: { select: { code: true } } } } },
  });
  const since = now.getTime() - STRIKE_WINDOW_MS;
  const strikes = rows.map(r => ({
    id: r.id,
    kind: r.kind,
    label: isStrikeKind(r.kind) ? STRIKE_LABEL[r.kind] : r.kind,
    note: r.note,
    deliveryId: r.deliveryId,
    orderCode: r.delivery?.order.code ?? null,
    createdBy: r.createdBy,
    createdAt: r.createdAt.toISOString(),
    revokedAt: r.revokedAt?.toISOString() ?? null,
    active: r.revokedAt === null && r.createdAt.getTime() >= since,
  }));
  return {
    strikes,
    activeStrikes: strikes.filter(s => s.active).length,
    blockedUntil: isBlocked(courier.blockedUntil, now) ? courier.blockedUntil!.toISOString() : null,
    blocked: isBlocked(courier.blockedUntil, now),
  };
}

/** Admin gives a strike by hand (suspicious delivery, customer complaint, mock GPS, ...). */
export async function adminAddCourierStrike(input: {
  adminId: string; courierId: string; kind: string; deliveryId?: string | null; note?: string | null; now?: Date;
}): Promise<StrikeResult> {
  requireAdmin(input.adminId);
  if (!isStrikeKind(input.kind)) throw new Error('STRIKE_TURI_NOTOGRI');
  const kind = input.kind;
  const note = cleanNote(input.note);
  const now = input.now ?? new Date();
  return db.$transaction(async tx => {
    const courier = await tx.courier.findUnique({ where: { id: input.courierId }, select: { id: true } });
    if (!courier) throw new Error('KURYER_TOPILMADI');
    if (input.deliveryId) {
      const d = await tx.courierDelivery.findUnique({ where: { id: input.deliveryId }, select: { courierId: true } });
      if (!d || d.courierId !== input.courierId) throw new Error('YETKAZISH_TOPILMADI');
    }
    const r = await addCourierStrikeTx(tx, { courierId: input.courierId, deliveryId: input.deliveryId ?? null, kind, note, createdBy: input.adminId, now });
    if (r.created) {
      await tx.adminAuditEvent.create({
        data: {
          actorId: input.adminId, action: 'COURIER_STRIKE_ADDED', targetType: 'Courier', targetId: input.courierId,
          details: { kind, deliveryId: input.deliveryId ?? null, note, activeStrikes: r.activeStrikes, blockedUntil: r.blockedUntil?.toISOString() ?? null },
        },
      });
    }
    return r;
  });
}

/** Revokes a mistaken strike. It does not lift a block by itself: the admin decides that separately. */
export async function adminRevokeCourierStrike(input: { adminId: string; strikeId: string; now?: Date }): Promise<{ changed: boolean }> {
  requireAdmin(input.adminId);
  const now = input.now ?? new Date();
  return db.$transaction(async tx => {
    const s = await tx.courierStrike.findUnique({ where: { id: input.strikeId }, select: { id: true, courierId: true, kind: true } });
    if (!s) throw new Error('STRIKE_TOPILMADI');
    const { count } = await tx.courierStrike.updateMany({ where: { id: s.id, revokedAt: null }, data: { revokedAt: now, revokedBy: input.adminId } });
    if (count === 1) {
      await tx.adminAuditEvent.create({
        data: { actorId: input.adminId, action: 'COURIER_STRIKE_REVOKED', targetType: 'Courier', targetId: s.courierId, details: { strikeId: s.id, kind: s.kind } },
      });
    }
    return { changed: count === 1 };
  });
}

/** Lifts a block now. The courier can switch "Ishdaman" on again. */
export async function adminUnblockCourier(input: { adminId: string; courierId: string; now?: Date }): Promise<{ changed: boolean }> {
  requireAdmin(input.adminId);
  const now = input.now ?? new Date();
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Courier" WHERE "id" = ${input.courierId} FOR UPDATE`;
    const c = await tx.courier.findUnique({ where: { id: input.courierId }, select: { blockedUntil: true } });
    if (!c) throw new Error('KURYER_TOPILMADI');
    if (!isBlocked(c.blockedUntil, now)) return { changed: false };
    await tx.courier.update({ where: { id: input.courierId }, data: { blockedUntil: null, dutyOffReason: null } });
    await tx.adminAuditEvent.create({
      data: { actorId: input.adminId, action: 'COURIER_UNBLOCKED', targetType: 'Courier', targetId: input.courierId, details: { previousBlockedUntil: c.blockedUntil?.toISOString() ?? null } },
    });
    return { changed: true };
  });
}
