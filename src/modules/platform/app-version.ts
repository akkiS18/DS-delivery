import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { isSupportAdmin } from '../support/service.js';

/**
 * "A new version is out" in the customer Android app (owner request 2026-12-02). The app carries its screens inside, so a fix reaches a phone
 * only after the update; Play's own auto-update is slow or off on many phones.
 *
 * Two numbers, set by an administrator with /appversion AFTER Google has published the version (otherwise "Yangilash" finds nothing new):
 *  - latest: the newest versionCode on Play. An older app shows a closable "Yangi versiya bor" strip.
 *  - min:    the oldest versionCode that may still be used. An older app shows a full screen "Ilovani yangilang" and nothing else
 *            (only for a version that would break orders). Missing = no minimum.
 * Both are sent to the app in GET /config. Only the APK reads them; the Telegram Mini App is always the newest.
 */
export const ANDROID_LATEST_KEY = 'android_latest_version_code';
export const ANDROID_MIN_KEY = 'android_min_version_code';
const MAX_CODE = 2_100_000_000; // Google Play's versionCode limit

type Tx = Prisma.TransactionClient | typeof db;
export interface AndroidAppVersions { latestVersionCode: number | null; minVersionCode: number | null }

const code = (v: string | null | undefined): number | null => {
  const n = Number(v);
  return v && /^\d{1,10}$/.test(v) && Number.isSafeInteger(n) && n >= 1 && n <= MAX_CODE ? n : null;
};

export async function androidAppVersions(tx: Tx = db): Promise<AndroidAppVersions> {
  const rows = await tx.platformSetting.findMany({ where: { key: { in: [ANDROID_LATEST_KEY, ANDROID_MIN_KEY] } }, select: { key: true, value: true } });
  const get = (k: string) => code(rows.find(r => r.key === k)?.value);
  return { latestVersionCode: get(ANDROID_LATEST_KEY), minVersionCode: get(ANDROID_MIN_KEY) };
}

/**
 * What the administrator typed after /appversion:
 *   ""          -> show the current values
 *   "27"        -> latest 27, the minimum stays
 *   "27 25"     -> latest 27, minimum 25
 *   "off"       -> both cleared (no strip, no lock)
 * A minimum above the latest is refused: the app would ask for a version Play does not have.
 */
export type AppVersionCommand =
  | { kind: 'SHOW' }
  | { kind: 'CLEAR' }
  | { kind: 'SET'; latest: number; min?: number }
  | { kind: 'INVALID'; reason: string };

export function parseAppVersionCommand(text: string): AppVersionCommand {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { kind: 'SHOW' };
  if (parts.length === 1 && /^(off|o‘chir|ochir|yo‘q|yoq)$/i.test(parts[0]!)) return { kind: 'CLEAR' };
  if (parts.length > 2) return { kind: 'INVALID', reason: 'Ko‘pi bilan ikkita son: /appversion <oxirgi> [eng kichik]' };
  const latest = code(parts[0]);
  if (latest === null) return { kind: 'INVALID', reason: `«${parts[0]}» versionCode emas (butun son, masalan 27).` };
  if (parts.length === 1) return { kind: 'SET', latest };
  const min = code(parts[1]);
  if (min === null) return { kind: 'INVALID', reason: `«${parts[1]}» versionCode emas (butun son, masalan 25).` };
  if (min > latest) return { kind: 'INVALID', reason: 'Eng kichik versiya oxirgisidan katta bo‘lolmaydi.' };
  return { kind: 'SET', latest, min };
}

/** Saves the numbers (an existing minimum above a new latest is lowered to it). Every change goes to AdminAuditEvent. */
export async function setAndroidAppVersions(input: { adminId: string; command: Extract<AppVersionCommand, { kind: 'SET' | 'CLEAR' }> }): Promise<AndroidAppVersions> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  return db.$transaction(async tx => {
    const before = await androidAppVersions(tx);
    let after: AndroidAppVersions;
    if (input.command.kind === 'CLEAR') {
      await tx.platformSetting.deleteMany({ where: { key: { in: [ANDROID_LATEST_KEY, ANDROID_MIN_KEY] } } });
      after = { latestVersionCode: null, minVersionCode: null };
    } else {
      const latest = input.command.latest;
      let min = input.command.min ?? before.minVersionCode;
      if (min !== null && min > latest) min = latest;
      const put = (key: string, value: number) =>
        tx.platformSetting.upsert({ where: { key }, create: { key, value: String(value), updatedBy: input.adminId }, update: { value: String(value), updatedBy: input.adminId } });
      await put(ANDROID_LATEST_KEY, latest);
      if (min === null) await tx.platformSetting.deleteMany({ where: { key: ANDROID_MIN_KEY } });
      else await put(ANDROID_MIN_KEY, min);
      after = { latestVersionCode: latest, minVersionCode: min };
    }
    await tx.adminAuditEvent.create({ data: {
      actorId: input.adminId, action: 'ANDROID_APP_VERSION_SET', targetType: 'PlatformSetting', targetId: ANDROID_LATEST_KEY,
      details: { before: { ...before }, after: { ...after } },
    } });
    return after;
  });
}
