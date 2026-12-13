/**
 * The customer's own position, as exact as the phone can give it. Asking once without `enableHighAccuracy` returns a Wi-Fi / mobile-tower guess
 * that is often 50-200 m off, so the pin stood next to the house instead of on it (owner 2026-12-13). Here the first answer is shown at once
 * and then replaced by better ones until it is exact enough or the time is up.
 */
export interface Fix { lat: number; lng: number; accuracy: number }
export type LocateProblem = 'denied' | 'unavailable';

/** Good enough to stop: the size of a house and its yard. */
export const EXACT_METERS = 20;
/** Worse than this and the customer is asked to move the pin by hand. */
export const ROUGH_METERS = 50;
const REFINE_MS = 15_000;

interface Handlers {
  /** Every better position; `last` = no more will come. */
  onFix: (fix: Fix, last: boolean) => void;
  onProblem: (p: LocateProblem) => void;
}

/** Returns a stop function (the customer moved the map himself, or the screen closed). */
export function locateBest({ onFix, onProblem }: Handlers, geo: Geolocation | undefined = typeof navigator === 'undefined' ? undefined : navigator.geolocation): () => void {
  if (!geo) { onProblem('unavailable'); return () => {}; }
  let best: Fix | null = null;
  let done = false;
  let watch: number | null = null;
  const stop = (): void => { done = true; clearTimeout(timer); if (watch !== null) geo.clearWatch(watch); };
  const finish = (problem: LocateProblem): void => {
    if (done) return;
    stop();
    if (best) onFix(best, true); else onProblem(problem);
  };
  const timer = setTimeout(() => finish('unavailable'), REFINE_MS);
  const take = (p: GeolocationPosition): void => {
    if (done) return;
    const fix: Fix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Number.isFinite(p.coords.accuracy) ? p.coords.accuracy : Infinity };
    if (best && fix.accuracy >= best.accuracy) return;
    best = fix;
    if (fix.accuracy <= EXACT_METERS) finish('unavailable'); else onFix(fix, false);
  };
  // An error after a first answer is not a failure (GPS lost indoors): the best answer so far counts.
  watch = geo.watchPosition(take, e => { if (e.code === 1) finish('denied'); else if (best) finish('unavailable'); }, { enableHighAccuracy: true, maximumAge: 0, timeout: REFINE_MS });
  if (done) geo.clearWatch(watch); // answered while subscribing
  // Phones that answer the exact request only under the open sky: the rough answer is still better than nothing, and is marked as rough.
  if (!done) geo.getCurrentPosition(take, () => { /* the watch decides */ }, { enableHighAccuracy: false, maximumAge: 30_000, timeout: 8_000 });
  return stop;
}
