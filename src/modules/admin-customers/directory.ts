import { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { standingOfCustomer, BLOCK_AT, CASH_OFF_AT } from '../customer-strikes/service.js';
import { channelOf, type OrderChannel } from '../admin-today/orders.js';

/** DS Admin for Windows, "Mijozlar": everybody who ever ordered (or has a strike or a block), newest order first. READ-ONLY. */
export type DirectoryFilter = 'ALL' | 'CASH_OFF' | 'BLOCKED';
export interface DirectoryRow { id: string; name: string | null; phone: string | null; delivered: number; deliveredSom: number; lastOrderAt: string | null; cashAllowed: boolean; blocked: boolean }
export const DIRECTORY_PAGE = 50;

const like = (q: string): string => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

/** The standing here is the rule of customer-strikes (standingOfCustomer) written as one query, so a page of customers is one round trip; a test keeps the two equal. */
export async function customerDirectory(input: { q?: string | undefined; filter: DirectoryFilter; offset: number }): Promise<{ customers: DirectoryRow[]; counts: { cashOff: number; blocked: number }; nextOffset: number | null }> {
  const q = input.q?.trim() ?? '';
  const digits = q.replace(/\D/g, '');
  const match: Prisma.Sql[] = [];
  if (q) {
    if (digits.length >= 4 && /^[\d\s()+-]+$/.test(q)) match.push(Prisma.sql`c."phone" LIKE ${like(digits)}`);
    else match.push(Prisma.sql`c."displayName" ILIKE ${like(q)}`, Prisma.sql`EXISTS (SELECT 1 FROM "Order" x WHERE x."customerId" = c."id" AND x."code" = ${q.replace(/^#/, '').toUpperCase()})`);
  }
  const base = Prisma.sql`
    WITH struck AS (
      SELECT COALESCE(c."mergedIntoId", c."id") AS id, COUNT(*)::int AS n FROM "CustomerStrike" s JOIN "Customer" c ON c."id" = s."customerId" WHERE s."revokedAt" IS NULL GROUP BY 1
    ), closed AS (
      SELECT DISTINCT COALESCE(c."mergedIntoId", c."id") AS id FROM "Customer" c WHERE c."blockedAt" IS NOT NULL
    ), bad_phone AS (
      SELECT c."phone" AS phone FROM "CustomerStrike" s JOIN "Customer" c ON c."id" = s."customerId" WHERE s."revokedAt" IS NULL AND c."phone" IS NOT NULL
      UNION SELECT o."phoneSnapshot" FROM "CustomerStrike" s JOIN "Order" o ON o."id" = s."orderId" WHERE s."revokedAt" IS NULL AND o."phoneSnapshot" IS NOT NULL
      UNION SELECT c."phone" FROM "Customer" c WHERE c."blockedAt" IS NOT NULL AND c."phone" IS NOT NULL
    ), people AS (
      SELECT c."id", c."displayName" AS name, c."phone", a.delivered, a.delivered_som, a.last_at,
        (closed.id IS NOT NULL OR COALESCE(struck.n, 0) >= ${BLOCK_AT}) AS blocked,
        (closed.id IS NOT NULL OR COALESCE(struck.n, 0) >= ${CASH_OFF_AT} OR EXISTS (SELECT 1 FROM "Customer" f JOIN bad_phone b ON b.phone = f."phone" WHERE f."id" = c."id" OR f."mergedIntoId" = c."id")) AS cash_off
      FROM "Customer" c
      LEFT JOIN struck ON struck.id = c."id" LEFT JOIN closed ON closed.id = c."id"
      LEFT JOIN LATERAL (
        SELECT COUNT(*) FILTER (WHERE o."status" IN ('COMPLETED', 'DELIVERY_ASSUMED'))::int AS delivered, COALESCE(SUM(o."totalSom") FILTER (WHERE o."status" IN ('COMPLETED', 'DELIVERY_ASSUMED')), 0)::float8 AS delivered_som, MAX(o."createdAt") AS last_at
        FROM "Order" o WHERE o."customerId" = c."id" AND o."createdViaBot" AND NOT o."paymentIsTest" AND NOT o."isDemo"
      ) a ON true
      WHERE c."mergedIntoId" IS NULL AND c."deletedAt" IS NULL AND (a.last_at IS NOT NULL OR struck.id IS NOT NULL OR closed.id IS NOT NULL${q ? Prisma.sql` OR true` : Prisma.empty})
        ${match.length ? Prisma.sql`AND (${Prisma.join(match, ' OR ')})` : Prisma.empty}
    )`;
  const only = input.filter === 'BLOCKED' ? Prisma.sql`WHERE blocked` : input.filter === 'CASH_OFF' ? Prisma.sql`WHERE cash_off AND NOT blocked` : Prisma.empty;
  const [rows, counts] = await Promise.all([
    db.$queryRaw<Array<{ id: string; name: string | null; phone: string | null; delivered: number; delivered_som: number; last_at: Date | null; blocked: boolean; cash_off: boolean }>>`${base} SELECT * FROM people ${only} ORDER BY last_at DESC NULLS LAST, "id" LIMIT ${DIRECTORY_PAGE + 1} OFFSET ${input.offset}`,
    db.$queryRaw<Array<{ cash_off: number; blocked: number }>>`${base} SELECT COUNT(*) FILTER (WHERE cash_off AND NOT blocked)::int AS cash_off, COUNT(*) FILTER (WHERE blocked)::int AS blocked FROM people`,
  ]);
  return {
    customers: rows.slice(0, DIRECTORY_PAGE).map(r => ({ id: r.id, name: r.name, phone: r.phone, delivered: r.delivered, deliveredSom: Math.round(r.delivered_som), lastOrderAt: r.last_at?.toISOString() ?? null, cashAllowed: !r.cash_off, blocked: r.blocked })),
    counts: { cashOff: counts[0]?.cash_off ?? 0, blocked: counts[0]?.blocked ?? 0 },
    nextOffset: rows.length > DIRECTORY_PAGE ? input.offset + DIRECTORY_PAGE : null,
  };
}

export interface CustomerPlace { text: string; lat: number | null; lng: number | null; lastAt: string | null }
export interface CustomerProfile {
  id: string; name: string | null; phone: string | null; channel: OrderChannel; cashAllowed: boolean; blocked: boolean;
  delivered: number; deliveredSom: number; cancelled: number; lastRating: number | null; places: CustomerPlace[];
}

/** Saved addresses first come from the last orders (where the food really went), then the profile's own; the same spot is listed once. */
export function mergePlaces(list: CustomerPlace[], max = 5): CustomerPlace[] {
  const out: CustomerPlace[] = [];
  const same = (a: CustomerPlace, b: CustomerPlace): boolean => (a.lat !== null && b.lat !== null
    ? Math.hypot((a.lat - b.lat) * 111_000, (a.lng! - b.lng!) * 85_000) < 40
    : a.text.trim().toLowerCase() === b.text.trim().toLowerCase());
  for (const p of list) if (p.text.trim() && !out.some(o => same(o, p))) out.push(p);
  return out.slice(0, max);
}

export async function customerProfile(id: string): Promise<CustomerProfile | null> {
  const c = await db.customer.findUnique({ where: { id }, select: {
    id: true, displayName: true, phone: true, telegramUserId: true, deletedAt: true, _count: { select: { guestSessions: true } },
    addresses: { orderBy: [{ lastUsedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], take: 10, select: { addressText: true, lat: true, lng: true, lastUsedAt: true } },
  } });
  if (!c || c.deletedAt) return null;
  const real = { customerId: id, createdViaBot: true, paymentIsTest: false, isDemo: false } as const;
  const [standing, done, cancelled, rating, last] = await Promise.all([
    standingOfCustomer(db, id),
    db.order.aggregate({ where: { ...real, status: { in: ['COMPLETED', 'DELIVERY_ASSUMED'] } }, _count: { _all: true }, _sum: { totalSom: true } }),
    db.order.count({ where: { ...real, status: { in: ['CUSTOMER_CANCELLED', 'RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED', 'PAYMENT_EXPIRED', 'CANCELLED', 'FAILED'] } } }),
    db.orderRating.findFirst({ where: { customerId: id }, orderBy: { createdAt: 'desc' }, select: { stars: true } }),
    db.order.findMany({ where: { ...real, deliveryMode: { not: 'PICKUP' } }, orderBy: { createdAt: 'desc' }, take: 20, select: { addressText: true, deliveryLat: true, deliveryLng: true, createdAt: true } }),
  ]);
  return {
    id: c.id, name: c.displayName, phone: c.phone, channel: channelOf(c.telegramUserId, c._count.guestSessions), cashAllowed: standing.cashAllowed, blocked: standing.blocked,
    delivered: done._count._all, deliveredSom: done._sum.totalSom ?? 0, cancelled, lastRating: rating?.stars ?? null,
    places: mergePlaces([...last.map(o => ({ text: o.addressText, lat: o.deliveryLat, lng: o.deliveryLng, lastAt: o.createdAt.toISOString() })),
      ...c.addresses.map(a => ({ text: a.addressText, lat: a.lat, lng: a.lng, lastAt: a.lastUsedAt?.toISOString() ?? null }))]),
  };
}
