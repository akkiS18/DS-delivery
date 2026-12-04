import { createHash, randomBytes } from 'node:crypto';
import { db } from '../../lib/db.js';
import { normalizeUzPhone } from '../../bot/checkout.js';
import { dummyHash, verifyPassword } from '../restaurant-auth/password.js';
import { authConfig, isThrottled } from '../restaurant-auth/service.js';

/**
 * Sign-in for the DS Kuryer app (K0). Same model as the taxi and restaurant apps: the phone number is the login, an Argon2id password issued
 * by an administrator, an opaque bearer token of which only the SHA-256 is stored, throttled attempts, and a password reset or a deactivation
 * that signs every device out. The courier returned by `authenticateCourier` is the ONLY identity courier routes may use.
 */
function intEnv(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max: number): number {
  const n = Number(env[name] ?? fallback);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error(`${name} ${min}–${max} oralig‘ida bo‘lsin`);
  return n;
}
/** A courier's own phone: signed in for a month of no use (sliding), at most 2 devices (a spare phone). */
export function courierAuthConfig(env: NodeJS.ProcessEnv = process.env) {
  return {
    ...authConfig(env),
    sessionMs: intEnv(env, 'COURIER_SESSION_HOURS', 720, 1, 8760) * 3_600_000,
    maxSessions: intEnv(env, 'COURIER_MAX_SESSIONS', 2, 1, 10),
  };
}

const sha256 = (v: string): string => createHash('sha256').update(v).digest('hex');
export const courierAttemptKey = (kind: 'login' | 'ip', value: string): string => sha256(`courier-${kind}:${value}`);
export const hashCourierToken = (token: string): string => sha256(`courier-session:${token}`);
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export type PublicCourier = { id: string; name: string; phone: string; transport: string };
export type CourierLoginResult =
  | { result: 'OK'; token: string; expiresAt: Date; courier: PublicCourier }
  | { result: 'INVALID' }
  | { result: 'INACTIVE' }
  | { result: 'LOCKED'; retryAfterSeconds: number };

const pub = (c: { id: string; name: string; phone: string; transport: string }): PublicCourier => ({ id: c.id, name: c.name, phone: c.phone, transport: c.transport });

export async function loginCourier(input: { phone: string; password: string; ip: string }, now = new Date()): Promise<CourierLoginResult> {
  const cfg = courierAuthConfig();
  // An unparseable phone is still throttled and still pays for one Argon2 check, so a wrong format answers like a wrong password.
  const phone = normalizeUzPhone(input.phone) ?? `invalid:${input.phone.slice(0, 40)}`;
  const loginKey = courierAttemptKey('login', phone);
  const ipKey = courierAttemptKey('ip', input.ip);
  const since = new Date(now.getTime() - cfg.windowMs);
  const gate = await db.$transaction(async tx => {
    for (const k of [loginKey, ipKey].sort()) {
      await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7051, hashtext(${k}))`;
    }
    await tx.restaurantLoginAttempt.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 24 * 3_600_000) } } });
    const a = await tx.restaurantLoginAttempt.create({ data: { keyHash: loginKey } });
    const b = await tx.restaurantLoginAttempt.create({ data: { keyHash: ipKey } });
    const [loginFailures, ipFailures] = await Promise.all([loginKey, ipKey].map(keyHash =>
      tx.restaurantLoginAttempt.count({ where: { keyHash, success: false, createdAt: { gte: since } } })));
    return { ids: [a.id, b.id], throttled: isThrottled(loginFailures!, ipFailures!, cfg) };
  });
  if (gate.throttled) return { result: 'LOCKED', retryAfterSeconds: Math.ceil(cfg.windowMs / 1000) };

  const courier = phone.startsWith('+') ? await db.courier.findUnique({ where: { phone } }) : null;
  const ok = await verifyPassword(input.password, courier?.passwordHash ?? await dummyHash());
  if (!ok || !courier) return { result: 'INVALID' };

  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + cfg.sessionMs);
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7052, hashtext(${courier.id}))`;
    await tx.restaurantLoginAttempt.updateMany({ where: { OR: [{ id: { in: gate.ids } }, { keyHash: loginKey, success: false }] }, data: { success: true } });
    // Re-read under the lock: a deactivation or a password reset that raced this sign-in wins.
    const fresh = await tx.courier.findUnique({ where: { id: courier.id } });
    if (!fresh || fresh.passwordVersion !== courier.passwordVersion) return { result: 'INVALID' } as const;
    if (!fresh.isActive) return { result: 'INACTIVE' } as const;
    await tx.courierSession.create({ data: { tokenHash: hashCourierToken(token), courierId: fresh.id, passwordVersion: fresh.passwordVersion, expiresAt } });
    const stale = await tx.courierSession.findMany({
      where: { courierId: fresh.id, revokedAt: null, expiresAt: { gt: now } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: cfg.maxSessions, select: { id: true },
    });
    if (stale.length) await tx.courierSession.updateMany({ where: { id: { in: stale.map(s => s.id) }, revokedAt: null }, data: { revokedAt: now } });
    return { result: 'OK', token, expiresAt, courier: pub(fresh) } as const;
  });
}

export type CourierAuthResult =
  | { ok: true; sessionId: string; expiresAt: Date; courier: PublicCourier }
  | { ok: false; reason: 'UNAUTHENTICATED' | 'COURIER_INACTIVE' };

export const courierBearerToken = (header: unknown): string | undefined =>
  typeof header === 'string' ? /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header)?.[1] : undefined;

/** Every protected request: token exists, not revoked, not expired, issued under the CURRENT password version, courier still active. */
export async function authenticateCourier(token: string | undefined, now = new Date()): Promise<CourierAuthResult> {
  if (!token || !TOKEN_RE.test(token)) return { ok: false, reason: 'UNAUTHENTICATED' };
  const s = await db.courierSession.findUnique({ where: { tokenHash: hashCourierToken(token) }, include: { courier: true } });
  if (!s || s.revokedAt || s.expiresAt <= now) return { ok: false, reason: 'UNAUTHENTICATED' };
  if (s.courier.passwordVersion !== s.passwordVersion) return { ok: false, reason: 'UNAUTHENTICATED' };
  if (!s.courier.isActive) return { ok: false, reason: 'COURIER_INACTIVE' };
  if (now.getTime() - s.lastSeenAt.getTime() > 15_000) {
    await db.courierSession.updateMany({ where: { id: s.id, revokedAt: null }, data: { lastSeenAt: now, expiresAt: new Date(now.getTime() + courierAuthConfig().sessionMs) } });
  }
  return { ok: true, sessionId: s.id, expiresAt: s.expiresAt, courier: pub(s.courier) };
}

export async function logoutCourier(sessionId: string, now = new Date()): Promise<boolean> {
  const { count } = await db.courierSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: now } });
  return count === 1;
}
