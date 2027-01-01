import { distanceMeters } from '../landmarks/geo.js';

/** Two pins of one house may differ by a hand's shake, not by a street. */
export const SAME_PLACE_M = 60;
export interface Place { addressText: string; lat: number | null; lng: number | null }

const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Is it certainly the same door? The text must be the same, and so must the pins: "… yaqinida" is written by the app for every house near one landmark,
 * so equal words alone prove nothing. A pin on one side only is a doubt, and a doubt is a "no".
 */
export function samePlace(a: Place, b: Place): boolean {
  if (!plain(a.addressText) || plain(a.addressText) !== plain(b.addressText)) return false;
  const pinA = a.lat !== null && a.lng !== null ? { lat: a.lat, lng: a.lng } : null;
  const pinB = b.lat !== null && b.lng !== null ? { lat: b.lat, lng: b.lng } : null;
  if (!pinA || !pinB) return pinA === pinB;
  return distanceMeters(pinA, pinB) <= SAME_PLACE_M;
}

/** "+998 90 123-45-67" and "998901234567" are one phone. */
export const samePhone = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const x = (a ?? '').replace(/\D/g, '');
  return x.length >= 9 && x.slice(-9) === (b ?? '').replace(/\D/g, '').slice(-9);
};
