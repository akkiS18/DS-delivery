import { dayKey, dayName, nearDay, shiftDay } from './format';

/** The stretch of days a money or report page looks at. A week is the last seven days, a month is a calendar month; nothing reaches past today. */
export type Span = 'DAY' | 'WEEK' | 'MONTH' | 'OWN' | 'ALL';
export interface Period { span: Span; from: string; to: string }
/** The server's own limit (history-query.ts). */
export const MAX_DAYS = 366;

const least = (a: string, b: string): string => (a < b ? a : b);
export const daysIn = (p: Pick<Period, 'from' | 'to'>): number => Math.round((Date.parse(p.to) - Date.parse(p.from)) / 86_400_000) + 1;
const month = (first: string, today: string): Period => ({ span: 'MONTH', from: first, to: least(shiftDay(`${shiftDay(first, 31).slice(0, 7)}-01`, -1), today) });

export function periodOf(span: Span, was?: Period, today = dayKey()): Period {
  if (span === 'WEEK') return { span, from: shiftDay(today, -6), to: today };
  if (span === 'MONTH') return month(`${today.slice(0, 7)}-01`, today);
  if (span === 'OWN' && was) return { ...was, span };
  return { span, from: today, to: today };
}

/** One step back or forward; null = there is nothing there yet. */
export function stepPeriod(p: Period, dir: 1 | -1, today = dayKey()): Period | null {
  if (p.span === 'ALL' || (dir === 1 && p.to >= today)) return null;
  if (p.span === 'MONTH') return month(`${shiftDay(p.from, dir === 1 ? 31 : -1).slice(0, 7)}-01`, today);
  const n = daysIn(p) * dir;
  const to = least(shiftDay(p.to, n), today);
  return { span: p.span, from: shiftDay(to, 1 - daysIn(p)), to };
}

/** Two dates as somebody picks them: in any order, not in the future, not longer than the server answers for. */
export function ownPeriod(a: string, b: string, today = dayKey()): Period {
  const [x, y] = a <= b ? [a, b] : [b, a];
  const to = least(y, today), from = least(x, to);
  return { span: 'OWN', from: daysIn({ from, to }) > MAX_DAYS ? shiftDay(to, 1 - MAX_DAYS) : from, to };
}

/** "Bugun, 30-dekabr", "24–30-dekabr", "28-dekabr – 3-yanvar". */
export function periodText(p: Pick<Period, 'from' | 'to'> & { span?: Span }, today = dayKey()): string {
  if (p.span === 'ALL') return 'Boşidan beri';
  if (p.from === p.to) return [nearDay(p.to, today), dayName(p.to, today)].filter(Boolean).join(', ');
  return p.from.slice(0, 7) === p.to.slice(0, 7) ? `${Number(p.from.slice(8))}–${dayName(p.to, today)}` : `${dayName(p.from, today)} – ${dayName(p.to, today)}`;
}
