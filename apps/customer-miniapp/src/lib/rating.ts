import { T, t } from '../i18n';
import type { Restaurant } from './types';

/** Quick reasons offered for 1-3 stars (the codes are the server's RATING_REASONS). Labels are shown through t(label). */
export const RATING_REASONS = [
  { code: 'COLD', label: T('Sovuq edi') },
  { code: 'TASTELESS', label: T('Mazasiz') },
  { code: 'WRONG_ITEM', label: T('Noto‘g‘ri taom') },
  { code: 'PACKAGING', label: T('Qadoq') },
  { code: 'LATE_COOKING', label: T('Kech tayyorlandi') },
  { code: 'OTHER', label: T('Boshqa') },
] as const;
export type ReasonCode = (typeof RATING_REASONS)[number]['code'];
export const NOTE_MAX = 200;

/** 1-3 stars also ask "what went wrong?". */
export const needsReasons = (stars: number): boolean => stars <= 3;

/** "18 ta baho • 7 ta sharh" (an older backend sends no number of texts: then only the ratings). */
export function ratingParts(r: NonNullable<Restaurant['rating']>): string {
  return [t('{n} ta baho', { n: r.count }), ...(r.reviews ? [t('{n} ta sharh', { n: r.reviews })] : [])].join(' • ');
}

/** "4.7 (128)" or null while nobody rated the restaurant. */
export function ratingText(r: Restaurant['rating'] | undefined): string | null {
  return r ? `${r.avg.toFixed(1)} (${r.count})` : null;
}

/** Initials for the photo placeholder: up to two letters from the first words of the name. */
export function initials(name: string): string {
  const letters = name.trim().split(/\s+/).slice(0, 2).map(w => [...w][0] ?? '').join('');
  return (letters || '?').toUpperCase();
}

/** A stable hue (0-359) from the name so each restaurant's placeholder keeps its own colour. */
export function nameHue(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) % 360;
  return h;
}
