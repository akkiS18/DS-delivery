import { z } from 'zod';
import type { RawItem } from './service.js';

export const SERVER_HEALTH_KEY = 'server_health_daily';

const serverHealthSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reportedAt: z.string().min(1),
  status: z.enum(['OK', 'WARN', 'CRITICAL']),
  ram: z.object({
    totalMb: z.number().nonnegative(),
    usedMb: z.number().nonnegative(),
    availMb: z.number().nonnegative(),
    usedPct: z.number().int().min(0).max(100),
  }),
  disk: z.object({
    totalGb: z.number().nonnegative(),
    usedGb: z.number().nonnegative(),
    availGb: z.number().nonnegative(),
    usedPct: z.number().int().min(0).max(100),
  }),
  uptimeHours: z.number().nonnegative(),
  hadOutage: z.boolean(),
  outageCount: z.number().int().nonnegative(),
  outageMinutes: z.number().int().nonnegative(),
  outageSummary: z.string(),
  containers: z.array(z.object({ name: z.string(), state: z.string() })),
});

export type ServerHealthReport = z.infer<typeof serverHealthSchema>;

const STALE_MS = 24 * 3_600_000;
const FUTURE_SKEW_MS = 5 * 60_000;

/** Parses the JSON written by `deploy/bin/daily-server-report.sh`; invalid/corrupt rows return null instead of crashing. */
export function parseServerHealthReport(raw: string | null | undefined): ServerHealthReport | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const checked = serverHealthSchema.safeParse(parsed);
  if (!checked.success) return null;
  if (Number.isNaN(Date.parse(checked.data.reportedAt))) return null;
  return checked.data;
}

const fmtGb = (mb: number): string => (mb / 1024).toFixed(1);

/**
 * Surfaces today's morning VPS report as a single medium-severity "Diqqat" notice (notify = true, alarm = false).
 * Returns null if the report is missing or older than 24 hours so stale snapshots never linger as "today's" morning notice.
 */
export function buildServerHealthAttentionItem(report: ServerHealthReport | null, now: Date): RawItem | null {
  if (!report) return null;
  const atMs = Date.parse(report.reportedAt);
  if (Number.isNaN(atMs)) return null;
  const ageMs = now.getTime() - atMs;
  if (ageMs > STALE_MS || ageMs < -FUTURE_SKEW_MS) return null;

  const title = report.status === 'CRITICAL'
    ? 'Server holati xavfli'
    : report.status === 'WARN'
      ? 'Ertalabki server hisoboti: diqqat'
      : 'Ertalabki server hisoboti: hammasi joyida';

  const outagePart = report.hadOutage
    ? `Uzilish: ${report.outageCount} marta (~${report.outageMinutes} daq)`
    : 'Uzilish bölmadi';

  const detail = `RAM ${report.ram.usedPct}% (${fmtGb(report.ram.usedMb)}/${fmtGb(report.ram.totalMb)} GB) · Xotira ${report.disk.usedPct}% (${report.disk.usedGb}/${report.disk.totalGb} GB) · ${outagePart}`;

  return {
    key: `SERVER_DAILY_REPORT:${report.day}`,
    kind: 'SERVER_DAILY_REPORT',
    title,
    detail,
    restaurant: null,
    orderCode: null,
    since: new Date(atMs),
  };
}
