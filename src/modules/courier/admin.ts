import { newHandoverCode } from './arrival.js';
import { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { normalizeUzPhone } from '../../bot/checkout.js';
import { hashPassword } from '../restaurant-auth/password.js';
import { generatePassword } from '../restaurant/provision.js';
import { isSupportAdmin } from '../support/service.js';
import { checkPolygon, isValidPoint, overlappingZones, type LatLng, type ZoneShape } from './geo.js';
import { courierPhotoUrl } from './photos.js';
import { quoteCourier, type CourierQuote, type PriceRow } from './pricing.js';
import { isCourierOnline } from './runtime-rules.js';
import { CASH_LIMIT_MAX_SOM, loadCourierSettings } from './settings.js';
import { addCourierStrikeTx, strikeSummaryText } from './strikes.js';
import { isProdRealMode } from './test-order.js';
import { BLOCK_FOREVER, defaultLostDebtSom, isBlocked, STRIKE_WINDOW_MS } from './watchdog-rules.js';
import { escapeHtml } from '../legal/pages.js';

type Tx = Prisma.TransactionClient | typeof db;

/**
 * DS Kuryer K0, administrator side: couriers, delivery zones, the zone-to-zone price table and restaurant pickup points. Every write checks
 * the administrator, runs in one transaction and leaves an AdminAuditEvent. Passwords are returned to the administrator exactly once and are
 * never written to the audit trail.
 */
const requireAdmin = (adminId: string): void => { if (!isSupportAdmin(adminId)) throw new Error('ADMIN_RUXSAT_YOQ'); };

export const TRANSPORTS = ['FOOT', 'BIKE', 'MOTO', 'CAR'] as const;
export type Transport = typeof TRANSPORTS[number];
const isTransport = (t: unknown): t is Transport => typeof t === 'string' && (TRANSPORTS as readonly string[]).includes(t);
const validLimit = (n: unknown): boolean => n === null || (Number.isInteger(n) && (n as number) >= 0 && (n as number) <= CASH_LIMIT_MAX_SOM);
const cleanName = (name: string, min: number, max: number): string => {
  const n = name.trim().replace(/\s+/g, ' ');
  if (n.length < min || n.length > max) throw new Error('NOM_NOTOGRI');
  return n;
};
const cleanOptionalText = (v: string | null | undefined, max: number, upper = false): string | null => {
  if (v === undefined || v === null) return null;
  const s = v.trim().replace(/\s+/g, ' ');
  if (!s) return null;
  if (s.length > max) throw new Error('VEHICLE_INFO_INVALID');
  return upper ? s.toUpperCase() : s;
};
const isUniqueViolation = (e: unknown): boolean => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

// ---------------------------------------------------------------- couriers

export interface CourierRow {
  id: string; name: string; phone: string; transport: string;
  vehicleModel: string | null; vehicleColor: string | null; vehiclePlate: string | null;
  driverPhotoUrl: string | null; vehiclePhotoUrl: string | null;
  isActive: boolean; isOnline: boolean;
  cashLimitSom: number | null; effectiveCashLimitSom: number; lastSeenAt: string | null; lastLocationAt: string | null; createdAt: string;
  /** K8: block (ISO) while in force, active strikes of the last 30 days, why the system switched duty off, last mock-GPS sighting. */
  blockedUntil: string | null; activeStrikes: number; dutyOffReason: string | null; mockSeenAt: string | null;
}

export async function listCouriers(adminId: string): Promise<CourierRow[]> {
  requireAdmin(adminId);
  const now = new Date();
  const [settings, couriers] = await Promise.all([
    loadCourierSettings(),
    db.courier.findMany({
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      include: {
        sessions: { where: { revokedAt: null }, orderBy: { lastSeenAt: 'desc' }, take: 1, select: { lastSeenAt: true } },
        photos: { select: { kind: true, version: true } },
        _count: { select: { strikes: { where: { revokedAt: null, createdAt: { gte: new Date(now.getTime() - STRIKE_WINDOW_MS) } } } } },
      },
    }),
  ]);
  return couriers.map(c => {
    const driverVer = c.photos.find(p => p.kind === 'DRIVER')?.version;
    const vehicleVer = c.photos.find(p => p.kind === 'VEHICLE')?.version;
    return {
      id: c.id, name: c.name, phone: c.phone, transport: c.transport,
      vehicleModel: c.vehicleModel, vehicleColor: c.vehicleColor, vehiclePlate: c.vehiclePlate,
      driverPhotoUrl: courierPhotoUrl(c.id, 'driver', driverVer),
      vehiclePhotoUrl: courierPhotoUrl(c.id, 'vehicle', vehicleVer),
      isActive: c.isActive,
      isOnline: isCourierOnline({ isActive: c.isActive, isOnline: c.isOnline, lastLocationAt: c.lastLocationAt }, now),
      cashLimitSom: c.cashLimitSom, effectiveCashLimitSom: c.cashLimitSom ?? settings.defaultCashLimitSom,
      lastSeenAt: c.sessions[0]?.lastSeenAt.toISOString() ?? null,
      lastLocationAt: c.lastLocationAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
      blockedUntil: isBlocked(c.blockedUntil, now) ? c.blockedUntil!.toISOString() : null,
      activeStrikes: c._count.strikes,
      dutyOffReason: c.isOnline ? null : c.dutyOffReason,
      mockSeenAt: c.mockSeenAt?.toISOString() ?? null,
    };
  });
}

export async function createCourier(input: {
  adminId: string; name: string; phone: string; transport: string; cashLimitSom?: number | null;
  vehicleModel?: string | null; vehicleColor?: string | null; vehiclePlate?: string | null;
}): Promise<{ id: string; name: string; phone: string; password: string }> {
  requireAdmin(input.adminId);
  const name = cleanName(input.name, 2, 80);
  const phone = normalizeUzPhone(input.phone);
  if (!phone) throw new Error('TELEFON_NOTOGRI');
  if (!isTransport(input.transport)) throw new Error('TRANSPORT_NOTOGRI');
  const cashLimitSom = input.cashLimitSom ?? null;
  if (!validLimit(cashLimitSom)) throw new Error('NAQD_LIMIT_NOTOGRI');
  const vehicleModel = input.transport === 'FOOT' ? null : cleanOptionalText(input.vehicleModel, 60);
  const vehicleColor = input.transport === 'FOOT' ? null : cleanOptionalText(input.vehicleColor, 40);
  const vehiclePlate = input.transport === 'FOOT' ? null : cleanOptionalText(input.vehiclePlate, 24, true);
  const password = generatePassword(phone.slice(4));
  const passwordHash = await hashPassword(password);
  try {
    const c = await db.$transaction(async tx => {
      const created = await tx.courier.create({
        data: { name, phone, transport: input.transport, cashLimitSom, vehicleModel, vehicleColor, vehiclePlate, passwordHash, createdBy: input.adminId },
      });
      await tx.adminAuditEvent.create({
        data: { actorId: input.adminId, action: 'COURIER_CREATED', targetType: 'Courier', targetId: created.id, details: { name, phone, transport: input.transport, cashLimitSom, vehicleModel, vehicleColor, vehiclePlate } },
      });
      return created;
    });
    return { id: c.id, name: c.name, phone: c.phone, password };
  } catch (e) {
    if (isUniqueViolation(e)) throw new Error('KURYER_BOR');
    throw e;
  }
}

/** Changes what was sent. Deactivating signs every device out at once (the courier can no longer receive orders or see customer data). */
export async function updateCourier(input: {
  adminId: string; courierId: string;
  patch: {
    name?: string; transport?: string; cashLimitSom?: number | null; isActive?: boolean;
    vehicleModel?: string | null; vehicleColor?: string | null; vehiclePlate?: string | null;
  };
}): Promise<CourierRow | null> {
  requireAdmin(input.adminId);
  const p = input.patch;
  const data: Prisma.CourierUpdateInput = {};
  if (p.name !== undefined) data.name = cleanName(p.name, 2, 80);
  if (p.transport !== undefined) { if (!isTransport(p.transport)) throw new Error('TRANSPORT_NOTOGRI'); data.transport = p.transport; }
  if (p.cashLimitSom !== undefined) { if (!validLimit(p.cashLimitSom)) throw new Error('NAQD_LIMIT_NOTOGRI'); data.cashLimitSom = p.cashLimitSom; }
  if (p.isActive !== undefined) { if (typeof p.isActive !== 'boolean') throw new Error('SOZLAMA_NOTOGRI'); data.isActive = p.isActive; }
  if (p.vehicleModel !== undefined) data.vehicleModel = cleanOptionalText(p.vehicleModel, 60);
  if (p.vehicleColor !== undefined) data.vehicleColor = cleanOptionalText(p.vehicleColor, 40);
  if (p.vehiclePlate !== undefined) data.vehiclePlate = cleanOptionalText(p.vehiclePlate, 24, true);
  const found = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7052, hashtext(${input.courierId}))`;
    const before = await tx.courier.findUnique({ where: { id: input.courierId } });
    if (!before) return false;
    const changes: Record<string, { previous: unknown; next: unknown }> = {};
    for (const k of ['name', 'transport', 'cashLimitSom', 'isActive', 'vehicleModel', 'vehicleColor', 'vehiclePlate'] as const) {
      if (k in data && (data as Record<string, unknown>)[k] !== before[k]) changes[k] = { previous: before[k], next: (data as Record<string, unknown>)[k] };
    }
    if (Object.keys(changes).length === 0) return true;
    const nextData: Prisma.CourierUpdateInput = changes.isActive?.next === false
      ? { ...data, isOnline: false, onlineSince: null }
      : data;
    await tx.courier.update({ where: { id: before.id }, data: nextData });
    if (changes.isActive?.next === false) await tx.courierSession.updateMany({ where: { courierId: before.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.adminAuditEvent.create({ data: { actorId: input.adminId, action: 'COURIER_UPDATED', targetType: 'Courier', targetId: before.id, details: changes as Prisma.InputJsonValue } });
    return true;
  });
  if (!found) return null;
  return (await listCouriers(input.adminId)).find(c => c.id === input.courierId) ?? null;
}

/** A new password; the old one stops working and every device is signed out (passwordVersion bump). */
export async function resetCourierPassword(input: { adminId: string; courierId: string }): Promise<{ name: string; phone: string; password: string } | null> {
  requireAdmin(input.adminId);
  const c = await db.courier.findUnique({ where: { id: input.courierId }, select: { phone: true } });
  if (!c) return null;
  const password = generatePassword(c.phone.slice(4)); // already meets the password policy
  const passwordHash = await hashPassword(password);
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7052, hashtext(${input.courierId}))`;
    const now = new Date();
    const moved = await tx.courier.update({ where: { id: input.courierId }, data: { passwordHash, passwordVersion: { increment: 1 }, passwordChangedAt: now } });
    await tx.courierSession.updateMany({ where: { courierId: moved.id, revokedAt: null }, data: { revokedAt: now } });
    await tx.adminAuditEvent.create({ data: { actorId: input.adminId, action: 'COURIER_PASSWORD_RESET', targetType: 'Courier', targetId: moved.id, details: { passwordVersion: moved.passwordVersion } } });
    return { name: moved.name, phone: moved.phone, password };
  });
}

// ---------------------------------------------------------------- zones and prices

export interface ZoneRow { id: string; name: string; isActive: boolean; polygon: LatLng[]; updatedAt: string }
export interface ZoneBoard { zones: ZoneRow[]; prices: PriceRow[]; overlaps: Array<[string, string]> }

const asPolygon = (json: Prisma.JsonValue): LatLng[] => (Array.isArray(json) ? json : []) as unknown as LatLng[];

/** Active zones and the whole price table, as the quote uses them. */
export async function loadZoneData(tx: Tx = db): Promise<{ zones: ZoneShape[]; prices: PriceRow[] }> {
  const [zones, prices] = await Promise.all([
    tx.deliveryZone.findMany({ where: { isActive: true }, select: { id: true, polygon: true } }),
    tx.zonePrice.findMany({ where: { fromZone: { isActive: true }, toZone: { isActive: true } }, select: { fromZoneId: true, toZoneId: true, priceSom: true } }),
  ]);
  return { zones: zones.map(z => ({ id: z.id, polygon: asPolygon(z.polygon) })), prices };
}

export async function zoneBoard(adminId: string): Promise<ZoneBoard> {
  requireAdmin(adminId);
  const [zones, prices] = await Promise.all([
    db.deliveryZone.findMany({ orderBy: [{ isActive: 'desc' }, { name: 'asc' }] }),
    db.zonePrice.findMany({ select: { fromZoneId: true, toZoneId: true, priceSom: true } }),
  ]);
  const rows = zones.map(z => ({ id: z.id, name: z.name, isActive: z.isActive, polygon: asPolygon(z.polygon), updatedAt: z.updatedAt.toISOString() }));
  return { zones: rows, prices, overlaps: overlappingZones(rows.filter(z => z.isActive)) };
}

/** Refuses a shape that would overlap another ACTIVE zone: a point in two zones would have no price (AMBIGUOUS). A shared border is fine. */
async function assertNoOverlap(tx: Prisma.TransactionClient, zoneId: string | null, polygon: LatLng[]): Promise<void> {
  const others = await tx.deliveryZone.findMany({ where: { isActive: true, ...(zoneId ? { id: { not: zoneId } } : {}) }, select: { id: true, name: true, polygon: true } });
  const me = { id: zoneId ?? '__new__', polygon };
  for (const o of others) {
    if (overlappingZones([me, { id: o.id, polygon: asPolygon(o.polygon) }]).length) throw Object.assign(new Error('ZONA_USTMA_UST'), { zoneName: o.name });
  }
}

export async function createZone(input: { adminId: string; name: string; points: unknown }): Promise<ZoneRow> {
  requireAdmin(input.adminId);
  const name = cleanName(input.name, 1, 60);
  const shape = checkPolygon(input.points);
  if (!shape.ok) throw Object.assign(new Error('ZONA_SHAKLI_NOTOGRI'), { reason: shape.reason });
  try {
    const z = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7053, hashtext('courier-zones'))`;
      await assertNoOverlap(tx, null, shape.polygon);
      const created = await tx.deliveryZone.create({ data: { name, polygon: shape.polygon as unknown as Prisma.InputJsonValue, createdBy: input.adminId } });
      await tx.adminAuditEvent.create({ data: { actorId: input.adminId, action: 'COURIER_ZONE_CREATED', targetType: 'DeliveryZone', targetId: created.id, details: { name, points: shape.polygon.length } } });
      return created;
    });
    return { id: z.id, name: z.name, isActive: z.isActive, polygon: asPolygon(z.polygon), updatedAt: z.updatedAt.toISOString() };
  } catch (e) {
    if (isUniqueViolation(e)) throw new Error('ZONA_NOMI_BOR');
    throw e;
  }
}

/** Rename, reshape or switch a zone on/off. Switching one on (or reshaping an active one) checks the overlap again. */
export async function updateZone(input: { adminId: string; zoneId: string; patch: { name?: string; points?: unknown; isActive?: boolean } }): Promise<ZoneRow | null> {
  requireAdmin(input.adminId);
  const p = input.patch;
  const name = p.name !== undefined ? cleanName(p.name, 1, 60) : undefined;
  let polygon: LatLng[] | undefined;
  if (p.points !== undefined) {
    const shape = checkPolygon(p.points);
    if (!shape.ok) throw Object.assign(new Error('ZONA_SHAKLI_NOTOGRI'), { reason: shape.reason });
    polygon = shape.polygon;
  }
  if (p.isActive !== undefined && typeof p.isActive !== 'boolean') throw new Error('SOZLAMA_NOTOGRI');
  try {
    return await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7053, hashtext('courier-zones'))`;
      const before = await tx.deliveryZone.findUnique({ where: { id: input.zoneId } });
      if (!before) return null;
      const nextActive = p.isActive ?? before.isActive;
      const nextPolygon = polygon ?? asPolygon(before.polygon);
      if (nextActive) await assertNoOverlap(tx, before.id, nextPolygon);
      const z = await tx.deliveryZone.update({ where: { id: before.id }, data: {
        ...(name !== undefined ? { name } : {}), ...(polygon ? { polygon: polygon as unknown as Prisma.InputJsonValue } : {}), ...(p.isActive !== undefined ? { isActive: p.isActive } : {}),
      } });
      await tx.adminAuditEvent.create({ data: { actorId: input.adminId, action: 'COURIER_ZONE_UPDATED', targetType: 'DeliveryZone', targetId: z.id, details: {
        ...(name !== undefined && name !== before.name ? { name: { previous: before.name, next: name } } : {}),
        ...(polygon ? { points: { previous: asPolygon(before.polygon).length, next: polygon.length } } : {}),
        ...(p.isActive !== undefined && p.isActive !== before.isActive ? { isActive: { previous: before.isActive, next: p.isActive } } : {}),
      } } });
      return { id: z.id, name: z.name, isActive: z.isActive, polygon: asPolygon(z.polygon), updatedAt: z.updatedAt.toISOString() };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new Error('ZONA_NOMI_BOR');
    throw e;
  }
}

export const PRICE_MIN_SOM = 1_000;
export const PRICE_MAX_SOM = 1_000_000;

/** Sets (priceSom) or clears (null) several cells of the zone-to-zone table at once, all or nothing. Returns how many cells really changed. */
export async function setZonePrices(input: { adminId: string; prices: Array<{ fromZoneId: string; toZoneId: string; priceSom: number | null }> }): Promise<{ changed: number }> {
  requireAdmin(input.adminId);
  if (input.prices.length === 0 || input.prices.length > 400) throw new Error('NARXLAR_SONI_NOTOGRI');
  const seen = new Set<string>();
  for (const r of input.prices) {
    const k = `${r.fromZoneId}|${r.toZoneId}`;
    if (seen.has(k)) throw new Error('NARX_TAKRORLANDI');
    seen.add(k);
    if (r.priceSom !== null && !(Number.isInteger(r.priceSom) && r.priceSom >= PRICE_MIN_SOM && r.priceSom <= PRICE_MAX_SOM)) throw new Error('NARX_NOTOGRI');
  }
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7053, hashtext('courier-zones'))`;
    const ids = [...new Set(input.prices.flatMap(r => [r.fromZoneId, r.toZoneId]))];
    if (await tx.deliveryZone.count({ where: { id: { in: ids } } }) !== ids.length) throw new Error('ZONA_TOPILMADI');
    const existing = await tx.zonePrice.findMany({ where: { OR: input.prices.map(r => ({ fromZoneId: r.fromZoneId, toZoneId: r.toZoneId })) } });
    const before = new Map(existing.map(e => [`${e.fromZoneId}|${e.toZoneId}`, e.priceSom]));
    const diff: Array<{ from: string; to: string; previous: number | null; next: number | null }> = [];
    for (const r of input.prices) {
      const prev = before.get(`${r.fromZoneId}|${r.toZoneId}`) ?? null;
      if (prev === r.priceSom) continue;
      if (r.priceSom === null) await tx.zonePrice.delete({ where: { fromZoneId_toZoneId: { fromZoneId: r.fromZoneId, toZoneId: r.toZoneId } } });
      else await tx.zonePrice.upsert({
        where: { fromZoneId_toZoneId: { fromZoneId: r.fromZoneId, toZoneId: r.toZoneId } },
        create: { fromZoneId: r.fromZoneId, toZoneId: r.toZoneId, priceSom: r.priceSom, updatedBy: input.adminId },
        update: { priceSom: r.priceSom, updatedBy: input.adminId },
      });
      diff.push({ from: r.fromZoneId, to: r.toZoneId, previous: prev, next: r.priceSom });
    }
    if (diff.length) await tx.adminAuditEvent.create({ data: { actorId: input.adminId, action: 'COURIER_PRICES_CHANGED', targetType: 'ZonePrice', targetId: 'table', details: { cells: diff } } });
    return { changed: diff.length };
  });
}

// ---------------------------------------------------------------- restaurant points and the price preview

/** Sets or clears (null) a restaurant's pickup point. Unknown restaurant = null. */
export async function setRestaurantPoint(input: { adminId: string; restaurantId: string; point: { lat: number; lng: number } | null }): Promise<{ id: string; name: string; lat: number | null; lng: number | null } | null> {
  requireAdmin(input.adminId);
  if (input.point && !isValidPoint(input.point.lat, input.point.lng)) throw new Error('NUQTA_NOTOGRI');
  const lat = input.point?.lat ?? null;
  const lng = input.point?.lng ?? null;
  return db.$transaction(async tx => {
    const before = await tx.restaurant.findUnique({ where: { id: input.restaurantId }, select: { id: true, name: true, pickupLat: true, pickupLng: true } });
    if (!before) return null;
    if (before.pickupLat === lat && before.pickupLng === lng) return { id: before.id, name: before.name, lat, lng };
    await tx.restaurant.update({ where: { id: before.id }, data: { pickupLat: lat, pickupLng: lng } });
    await tx.adminAuditEvent.create({ data: { actorId: input.adminId, action: 'RESTAURANT_POINT_SET', targetType: 'Restaurant', targetId: before.id, details: {
      previous: before.pickupLat === null ? null : [before.pickupLat, before.pickupLng], next: lat === null ? null : [lat, lng],
    } } });
    return { id: before.id, name: before.name, lat, lng };
  });
}

export async function listRestaurantPoints(adminId: string): Promise<Array<{ id: string; name: string; lat: number | null; lng: number | null; pickupAddress: string | null }>> {
  requireAdmin(adminId);
  const rows = await db.restaurant.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, pickupLat: true, pickupLng: true, pickupAddress: true } });
  return rows.map(r => ({ id: r.id, name: r.name, lat: r.pickupLat, lng: r.pickupLng, pickupAddress: r.pickupAddress }));
}

/** The editor's "try a point" check: what a customer at (lat, lng) would pay from this restaurant with the current zones and prices. */
export async function previewQuote(input: { adminId: string; restaurantId: string; lat: number; lng: number }): Promise<CourierQuote | null> {
  requireAdmin(input.adminId);
  if (!isValidPoint(input.lat, input.lng)) throw new Error('NUQTA_NOTOGRI');
  const r = await db.restaurant.findUnique({ where: { id: input.restaurantId }, select: { pickupLat: true, pickupLng: true } });
  if (!r) return null;
  const [{ zones, prices }, settings] = await Promise.all([loadZoneData(), loadCourierSettings()]);
  const restaurant: LatLng | null = r.pickupLat !== null && r.pickupLng !== null ? [r.pickupLat, r.pickupLng] : null;
  return quoteCourier({ restaurant, customer: [input.lat, input.lng], zones, prices, sharePercent: settings.sharePercent });
}

// ---------------------------------------------------------------- K3: admin deliveries & manual assign/reassign

export interface AdminCourierDeliveryRow {
  id: string;
  orderId: string;
  orderCode: string;
  orderStatus: string;
  status: string;
  roundNo: number;
  searchStartedAt: string;
  assignedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  deliveryFeeSom: number;
  dsShareSom: number;
  suspiciousDelivery: boolean;
  deliveredDistanceM: number | null;
  paymentMethod: 'CARD' | 'CASH';
  foodTotalSom: number;
  isTest: boolean;
  restaurant: { id: string; name: string };
  delivery: { addressText: string; phone: string | null };
  courier: { id: string; name: string; phone: string } | null;
  /** K8 watchdog and route summary. */
  courierLastLocationAt: string | null;
  silentAlertedAt: string | null;
  silentEscalatedAt: string | null;
  lateAlertedAt: string | null;
  lostAt: string | null;
  lostDebtSom: number | null;
  mockDetected: boolean;
  customerDisputeAt: string | null;
  transport: string | null;
  stats: {
    toRestaurantDistanceM: number | null; toCustomerDistanceM: number | null; toRestaurantSec: number | null; toCustomerSec: number | null;
    avgSpeedKmh: number | null; maxSpeedKmh: number | null; maxGapSec: number | null; trackPoints: number | null;
  } | null;
}

export async function listAdminCourierDeliveries(adminId: string, now = new Date()): Promise<AdminCourierDeliveryRow[]> {
  requireAdmin(adminId);
  const cutoff = new Date(now.getTime() - 6 * 3_600_000);
  const rows = await db.courierDelivery.findMany({
    where: {
      OR: [
        { status: { in: ['SEARCHING', 'OFFERED', 'ASSIGNED', 'PICKED_UP'] } },
        { updatedAt: { gte: cutoff } },
        // K8: a customer's "Yo'q, olmadim" stays on the list for a day.
        { customerDisputeAt: { gte: new Date(now.getTime() - 24 * 3_600_000) } },
      ],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 60,
    include: {
      courier: { select: { id: true, name: true, phone: true, lastLocationAt: true } },
      order: {
        select: {
          code: true,
          status: true,
          totalSom: true,
          paymentIsTest: true,
          addressText: true,
          phoneSnapshot: true,
          restaurant: { select: { id: true, name: true } },
          payment: { select: { method: true } },
        },
      },
    },
  });
  return rows.map(d => ({
    id: d.id,
    orderId: d.orderId,
    orderCode: d.order.code,
    orderStatus: d.order.status,
    status: d.status,
    roundNo: d.roundNo,
    searchStartedAt: d.searchStartedAt.toISOString(),
    assignedAt: d.assignedAt?.toISOString() ?? null,
    pickedUpAt: d.pickedUpAt?.toISOString() ?? null,
    deliveredAt: d.deliveredAt?.toISOString() ?? null,
    deliveryFeeSom: d.deliveryFeeSom,
    dsShareSom: d.dsShareSom,
    suspiciousDelivery: d.suspiciousDelivery,
    deliveredDistanceM: d.deliveredDistanceM,
    paymentMethod: d.foodCashSom > 0 || d.feeCashSom > 0 || d.order.payment?.method === 'CASH' ? 'CASH' : 'CARD',
    foodTotalSom: d.order.totalSom,
    isTest: d.order.paymentIsTest,
    restaurant: d.order.restaurant,
    delivery: { addressText: d.order.addressText, phone: d.order.phoneSnapshot },
    courier: d.courier ? { id: d.courier.id, name: d.courier.name, phone: d.courier.phone } : null,
    courierLastLocationAt: d.courier?.lastLocationAt?.toISOString() ?? null,
    silentAlertedAt: d.silentAlertedAt?.toISOString() ?? null,
    silentEscalatedAt: d.silentEscalatedAt?.toISOString() ?? null,
    lateAlertedAt: (d.deliveryLateAlertedAt ?? d.pickupLateAlertedAt)?.toISOString() ?? null,
    lostAt: d.lostAt?.toISOString() ?? null,
    lostDebtSom: d.lostDebtSom,
    mockDetected: d.mockDetected,
    customerDisputeAt: d.customerDisputeAt?.toISOString() ?? null,
    transport: d.transport,
    stats: d.statsComputedAt ? {
      toRestaurantDistanceM: d.toRestaurantDistanceM, toCustomerDistanceM: d.toCustomerDistanceM,
      toRestaurantSec: d.toRestaurantSec, toCustomerSec: d.toCustomerSec,
      avgSpeedKmh: d.avgSpeedKmh, maxSpeedKmh: d.maxSpeedKmh, maxGapSec: d.maxGapSec, trackPoints: d.trackPoints,
    } : null,
  }));
}

/**
 * Decision 28 & standard rule: admin may manually assign a searching/offered delivery or reassign an ASSIGNED one
 * to another active courier before "Taomni oldim" (PICKED_UP). Once picked up, reassignment is refused.
 */
export async function adminAssignCourier(input: {
  adminId: string;
  deliveryId: string;
  courierId: string;
  now?: Date;
}): Promise<{ changed: boolean; deliveryId: string; courierId: string; courierName: string; orderCode: string }> {
  requireAdmin(input.adminId);
  const now = input.now ?? new Date();
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7054, hashtext(${input.courierId}))`;
    const candidate = await tx.courierDelivery.findUnique({ where: { id: input.deliveryId }, select: { orderId: true } });
    if (!candidate) throw new Error('YETKAZISH_TOPILMADI');
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${candidate.orderId} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "CourierDelivery" WHERE "id" = ${input.deliveryId} FOR UPDATE`;

    const [courier, delivery] = await Promise.all([
      tx.courier.findUnique({ where: { id: input.courierId }, select: { id: true, name: true, isActive: true, transport: true, blockedUntil: true } }),
      tx.courierDelivery.findUniqueOrThrow({
        where: { id: input.deliveryId },
        include: { order: { select: { id: true, code: true, status: true } } },
      }),
    ]);
    if (!courier) throw new Error('KURYER_TOPILMADI');
    if (!courier.isActive) throw new Error('KURYER_FAOL_EMAS');
    if (isBlocked(courier.blockedUntil, now)) throw new Error('KURYER_BLOKLANGAN');
    if (!['SEARCHING', 'OFFERED', 'ASSIGNED'].includes(delivery.status)) {
      throw new Error('ALMASHTIRIB_BOLMAYDI');
    }
    if (delivery.status === 'ASSIGNED' && delivery.courierId === courier.id) {
      return { changed: false, deliveryId: delivery.id, courierId: courier.id, courierName: courier.name, orderCode: delivery.order.code };
    }

    await tx.courierOffer.updateMany({
      where: { deliveryId: delivery.id, status: 'PENDING' },
      data: { status: 'CANCELLED', respondedAt: now },
    });
    await tx.courierDelivery.update({
      where: { id: delivery.id },
      data: {
        status: 'ASSIGNED', courierId: courier.id, assignedAt: now, transport: courier.transport, handoverCode: newHandoverCode(),
        // K8: a new courier starts a new watchdog episode.
        silentAlertedAt: null, silentEscalatedAt: null, pickupLateAlertedAt: null,
      },
    });
    await tx.orderEvent.create({
      data: {
        orderId: delivery.orderId,
        actorTelegramId: input.adminId,
        actorType: 'ADMIN',
        action: 'COURIER_ADMIN_ASSIGNED',
        fromStatus: delivery.order.status,
        toStatus: delivery.order.status,
        details: {
          deliveryId: delivery.id,
          previousCourierId: delivery.courierId,
          courierId: courier.id,
          courierName: courier.name,
        },
      },
    });
    await tx.adminAuditEvent.create({
      data: {
        actorId: input.adminId,
        action: 'COURIER_DELIVERY_ASSIGNED',
        targetType: 'CourierDelivery',
        targetId: delivery.id,
        details: {
          orderId: delivery.orderId,
          previousCourierId: delivery.courierId,
          courierId: courier.id,
        },
      },
    });
    return { changed: true, deliveryId: delivery.id, courierId: courier.id, courierName: courier.name, orderCode: delivery.order.code };
  });
}

// ---------------------------------------------------------------- K8: "Kuryer yo'qoldi"

export interface MarkLostResult {
  changed: boolean;
  outcome: 'RESEARCH' | 'LOST';
  orderCode: string;
  courierName: string;
  debtSom: number;
  redispatched: boolean;
  strikeText: string;
}

/**
 * The courier vanished with an order (docs/PLAN_COURIER_APP.md, K8).
 *  - Food not taken yet (ASSIGNED): the delivery goes back to the search, the courier gets a strike. Nothing is lost.
 *  - Food taken (PICKED_UP): the delivery becomes LOST; a card order's food total is written to the courier's debt (the admin may change the
 *    amount; a cash order owes nothing: the courier paid the restaurant himself), the courier is blocked until an admin lifts it, and either a
 *    new search starts at once (`redispatch`: the restaurant cooks again) or the order waits for the admin's cancel / refund in the existing flow.
 * Idempotent: a second call on the same delivery changes nothing.
 */
export async function adminMarkCourierLost(input: {
  adminId: string;
  deliveryId: string;
  redispatch: boolean;
  debtSom?: number | null;
  note?: string | null;
  now?: Date;
}): Promise<MarkLostResult> {
  requireAdmin(input.adminId);
  const now = input.now ?? new Date();
  const note = cleanOptionalText(input.note ?? null, 300);
  if (input.debtSom !== undefined && input.debtSom !== null && (!Number.isInteger(input.debtSom) || input.debtSom < 0 || input.debtSom > 100_000_000)) {
    throw new Error('SUMMA_NOTOGRI');
  }
  return db.$transaction(async tx => {
    const candidate = await tx.courierDelivery.findUnique({ where: { id: input.deliveryId }, select: { orderId: true } });
    if (!candidate) throw new Error('YETKAZISH_TOPILMADI');
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${candidate.orderId} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "CourierDelivery" WHERE "id" = ${input.deliveryId} FOR UPDATE`;
    const d = await tx.courierDelivery.findUniqueOrThrow({
      where: { id: input.deliveryId },
      include: {
        courier: { select: { id: true, name: true } },
        order: { select: { id: true, code: true, status: true, totalSom: true, paymentIsTest: true, payment: { select: { method: true } } } },
      },
    });
    if (d.status === 'LOST') {
      return { changed: false, outcome: 'LOST', orderCode: d.order.code, courierName: d.courier?.name ?? '', debtSom: d.lostDebtSom ?? 0, redispatched: false, strikeText: '' };
    }
    if (!d.courier || (d.status !== 'ASSIGNED' && d.status !== 'PICKED_UP')) throw new Error('YOQOLDI_BOLMAYDI');
    const courier = d.courier;
    const event = (action: string, details: Record<string, unknown>) => tx.orderEvent.create({
      data: { orderId: d.orderId, actorTelegramId: input.adminId, actorType: 'ADMIN', action, fromStatus: d.order.status, toStatus: d.order.status, details: { deliveryId: d.id, courierId: courier.id, ...details } as object },
    });

    if (d.status === 'ASSIGNED') {
      await tx.courierDelivery.update({
        where: { id: d.id },
        data: { status: 'SEARCHING', courierId: null, roundNo: d.roundNo + 1, transport: null, silentAlertedAt: null, silentEscalatedAt: null, pickupLateAlertedAt: null },
      });
      const others = await tx.courierDelivery.count({ where: { courierId: courier.id, status: { in: ['ASSIGNED', 'PICKED_UP'] } } });
      if (others === 0) await tx.courier.update({ where: { id: courier.id }, data: { isOnline: false, onlineSince: null, dutyOffReason: 'SILENT' } });
      await event('COURIER_ADMIN_UNASSIGNED_LOST', { note });
      const strike = await addCourierStrikeTx(tx, { courierId: courier.id, deliveryId: d.id, kind: 'SILENT_ABANDON', note: note ?? 'Admin: kuryer yo‘qoldi (taom olinmagan)', createdBy: input.adminId, now });
      await tx.adminAuditEvent.create({ data: { actorId: input.adminId, action: 'COURIER_MARKED_LOST', targetType: 'CourierDelivery', targetId: d.id, details: { orderId: d.orderId, courierId: courier.id, outcome: 'RESEARCH', note } } });
      return { changed: true, outcome: 'RESEARCH', orderCode: d.order.code, courierName: courier.name, debtSom: 0, redispatched: true, strikeText: strikeSummaryText(strike, now) };
    }

    const isCash = d.foodCashSom > 0 || d.feeCashSom > 0 || d.order.payment?.method === 'CASH';
    const rawDebtSom = input.debtSom ?? defaultLostDebtSom({ isCash, foodTotalSom: d.order.totalSom });
    const debtSom = d.order.paymentIsTest && isProdRealMode() ? 0 : rawDebtSom;
    const moved = await tx.courierDelivery.updateMany({
      where: { id: d.id, status: 'PICKED_UP' },
      data: { status: 'LOST', lostAt: now, lostBy: input.adminId, lostNote: note, lostDebtSom: debtSom },
    });
    if (moved.count !== 1) throw new Error('YETKAZISH_ESKIRGAN');
    if (debtSom > 0) {
      await tx.courierLedgerEntry.create({
        data: { courierId: courier.id, kind: 'LOST_ORDER', deliveryId: d.id, orderId: d.orderId, dsShareDebtDeltaSom: debtSom, actorId: input.adminId, note: note ?? 'Taom bilan yo‘qoldi' },
      });
    }
    const others = await tx.courierDelivery.count({ where: { courierId: courier.id, status: { in: ['ASSIGNED', 'PICKED_UP'] } } });
    if (others === 0) await tx.courier.update({ where: { id: courier.id }, data: { isOnline: false, onlineSince: null } });
    const strike = await addCourierStrikeTx(tx, {
      courierId: courier.id, deliveryId: d.id, kind: 'LOST_WITH_ORDER', note: note ?? 'Taom bilan yo‘qoldi', createdBy: input.adminId, now, forceBlockUntil: BLOCK_FOREVER,
    });
    await event('COURIER_LOST', { debtSom, note, redispatch: input.redispatch });

    const terminal = ['CANCELLED', 'CUSTOMER_CANCELLED', 'RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED', 'PAYMENT_EXPIRED', 'FAILED', 'COMPLETED', 'CANCELLATION_REQUESTED'];
    let redispatched = false;
    if (input.redispatch && !terminal.includes(d.order.status)) {
      await tx.courierDelivery.create({
        data: {
          orderId: d.orderId, status: 'SEARCHING', deliveryFeeSom: d.deliveryFeeSom, dsShareSom: d.dsShareSom,
          foodCashSom: d.foodCashSom, feeCashSom: d.feeCashSom, searchStartedAt: now,
        },
      });
      await event('COURIER_SEARCH_STARTED', { trigger: 'COURIER_LOST' });
      redispatched = true;
    }
    await tx.adminAuditEvent.create({
      data: { actorId: input.adminId, action: 'COURIER_MARKED_LOST', targetType: 'CourierDelivery', targetId: d.id, details: { orderId: d.orderId, courierId: courier.id, outcome: 'LOST', debtSom, redispatched, note } },
    });
    return { changed: true, outcome: 'LOST', orderCode: d.order.code, courierName: courier.name, debtSom, redispatched, strikeText: strikeSummaryText(strike, now) };
  });
}

export function lostAlertText(r: MarkLostResult): string {
  const head = `#${escapeHtml(r.orderCode)}: kuryer ${escapeHtml(r.courierName)}`;
  if (r.outcome === 'RESEARCH') return `🔁 ${head} yo‘qoldi deb belgilandi (taom olinmagan edi). Buyurtma qayta qidiruvga tushdi. ${r.strikeText}.`;
  const debt = r.debtSom > 0 ? ` Kuryer qarziga ${r.debtSom.toLocaleString('ru-RU')} so‘m yozildi.` : '';
  const next = r.redispatched
    ? ' Yangi kuryer qidirilmoqda: restoranga taomni qayta tayyorlashni ayting.'
    : ' Buyurtmani bekor qilib, pulni mavjud tartibda qaytaring.';
  return `🚨 ${head} taom bilan yo‘qoldi.${debt} Kuryer bloklandi.${next}`;
}
