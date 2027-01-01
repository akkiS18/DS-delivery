/** Texts and numbers as the administrator reads them (the same rules as DS Admin on the phone, Format.kt). */
const TZ = 'Asia/Tashkent';
const clockFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: '2-digit' });
const keyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

export const ms = (iso: string | null | undefined): number | null => {
  const n = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** 12300000 -> "12 300 000" with spaces that never break the line. */
export const num = (n: number): string => (n < 0 ? '−' : '') + String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
export const som = (n: number): string => `${num(n)}\u00a0söm`;

export const clock = (iso: string | null | undefined): string => { const t = ms(iso); return t === null ? '' : clockFmt.format(t); };

/** "14:05" today, "29.12 14:05" on another day. */
export function stamp(iso: string | null | undefined, now = Date.now()): string {
  const t = ms(iso);
  if (t === null) return '';
  return keyFmt.format(t) === keyFmt.format(now) ? clockFmt.format(t) : `${dayFmt.format(t).replace('/', '.')} ${clockFmt.format(t)}`;
}

const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
/** The day in Tashkent as the server names it: "2026-12-30". */
export const dayKey = (t: number = Date.now()): string => keyFmt.format(t);
export const shiftDay = (key: string, days: number): string => new Date(Date.parse(`${key}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** "30-dekabr", with the year when it is another one. */
export function dayName(key: string, today = dayKey()): string {
  const [y = '', m = '', d = ''] = key.split('-');
  return `${Number(d)}-${MONTHS[Number(m) - 1] ?? ''}${key > shiftDay(today, -300) ? '' : ` ${y}`}`; // in January "25-dekabr" is clear without its year
}
export const nearDay = (key: string, today = dayKey()): string => (key === today ? 'Bugun' : key === shiftDay(today, -1) ? 'Keça' : '');
/** "bugun", "keça", "21-dekabr". */
export function dayOf(iso: string | null): string { const t = ms(iso); if (t === null) return ''; const k = dayKey(t); return nearDay(k).toLowerCase() || dayName(k); }
/** Minutes from the order to the door; null while it is not delivered. */
export function tookMin(createdAt: string, deliveredAt: string | null): number | null { const a = ms(createdAt), b = ms(deliveredAt); return a === null || b === null ? null : Math.max(0, Math.round((b - a) / 60_000)); }

/** 8 minutes -> ["8", "daq"], 130 -> ["2:10", "soat"], two days -> ["2", "kun"]; unknown -> ["", ""]. */
export function figure(seconds: number | null): [string, string] {
  if (seconds === null) return ['', ''];
  const m = Math.floor(seconds / 60);
  if (m < 60) return [String(m), 'daq'];
  if (m < 1440) return [`${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`, 'soat'];
  return [String(Math.floor(m / 1440)), 'kun'];
}
export const short = (seconds: number): string => figure(seconds).join(' ');

/** "6:24" under an hour: how long an urgent order has been waiting. */
export function waitClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return s < 3600 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : figure(s).join(' ');
}

/** "850 m" under a kilometre, else "2,3 km". */
export const road = (m: number): string => (m < 995 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);

export const dialable = (phone: string): string => phone.replace(/[^\d+]/g, '');

/** "+998901234567" -> "+998 90 123 45 67"; anything else as it was written. */
export function phoneText(phone: string): string {
  const m = /^\+?998(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(dialable(phone));
  return m ? `+998 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : phone;
}

/** Without the country, for a narrow line. */
export const phoneShort = (phone: string): string => phoneText(phone).replace('+998 ', '');

/** One spelling for both alphabets, so "shirin", "Şirin" and "Shirin" are the same word. */
export const fold = (s: string): string => s.toLowerCase()
  .replace(/ş/g, 'sh').replace(/ç/g, 'ch').replace(/[öō]/g, 'o').replace(/ğ/g, 'g').replace(/[‘’ʻʼ'`]/g, '').replace(/\s+/g, ' ').trim();
