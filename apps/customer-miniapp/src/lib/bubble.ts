/**
 * The bubble slider's motion (owner pick 2026-12-23, variant B): the next dish waits in a round bubble at the bottom right corner; the bubble grows into
 * the next slide while its dish flies to its place. Pure numbers only, so every position of the finger gives one exact picture.
 */
export const BUBBLE_R = 38;
/** How far a finger travels for one slide. */
export const DRAG_PX = 250;
/** How long a slide stays before the next one comes by itself. */
export const HOLD_S = 5;
const SPRING = 62;
const DAMPING = 15;
/** Quicker than this (px per ms) counts as a flick, however short it was. */
const FLICK = 0.35;

export const ease = (x: number): number => { const v = Math.max(0, Math.min(1, x)); return v * v * (3 - 2 * v); };
export const wrap = (i: number, n: number): number => ((i % n) + n) % n;
/** The bubble's centre in a card of this size. */
export const bubbleAt = (w: number, h: number): { x: number; y: number } => ({ x: w - 53, y: h - 55 });
/** Where the dish rests; a slide with a second line of text gives it a little more room above. */
export const dishBox = (w: number, h: number, twoLines: boolean): { x: number; y: number; w: number; h: number } =>
  ({ x: w * 0.56, y: h * (twoLines ? 0.57 : 0.51), w: w * 0.8, h: h * (twoLines ? 0.55 : 0.62) });

export interface SlideFrame {
  visible: boolean; z: number;
  /** Radius of the round window around the bubble's centre; the current slide is fully open. */
  radius: number;
  x: number; y: number; rotate: number; scale: number;
  text: number; textY: number;
  /** 0 = the old price, 1 = the new price with the old one crossed out. */
  price: number;
}

/** Slide `i` of `n` when the slider stands at `pos` (2.3 = 30% of the way from slide 2 to slide 3). `rest` = where its dish rests. */
export function slideFrame(i: number, n: number, pos: number, w: number, h: number, rest: { x: number; y: number }): SlideFrame {
  const k = Math.floor(pos + 1e-6);
  const p = Math.max(0, pos - k);
  const rel = wrap(i - k, n);
  const b = bubbleAt(w, h);
  const full = Math.hypot(w, h) + 1;
  const q = rel === 0 ? 1 : rel === 1 ? p : 0;
  const g = ease(q);
  const out = rel === 0 && n > 1 ? ease(p) : 0;
  const text = rel === 0 ? 1 - ease(p * 2.2) : ease((q - 0.55) / 0.4);
  return {
    visible: rel < 3, z: rel + 1,
    radius: rel === 0 ? full : rel === 1 ? BUBBLE_R + p ** 1.5 * (full - BUBBLE_R) : BUBBLE_R * ease((p - 0.7) / 0.3),
    x: b.x + (rest.x - b.x) * g - out * 60,
    y: b.y + (rest.y - b.y) * g - Math.sin(g * Math.PI) * 26,
    rotate: (q > 0 ? (1 - g) * -22 : 0) - out * 8,
    scale: 0.22 + 0.78 * g,
    text, textY: rel === 0 ? 0 : (1 - text) * 22,
    price: rel === 0 ? 1 : ease((q - 0.6) / 0.39),
  };
}

/** One step of the spring that carries the slider to its slide. */
export function springStep(pos: number, v: number, to: number, dt: number): { pos: number; v: number } {
  for (let i = 0; i < 3; i++) { v += (SPRING * (to - pos) - DAMPING * v) * dt / 3; pos += v * dt / 3; }
  return { pos, v };
}

/** Which slide a released finger goes to: at most one away from where it started. `vx` in px per ms, to the right positive. */
export function releaseTarget(from: number, pos: number, vx: number): number {
  const base = Math.round(from);
  const t = Math.abs(vx) > FLICK ? base + (vx < 0 ? 1 : -1) : Math.round(pos);
  return Math.max(base - 1, Math.min(base + 1, t));
}

/** The number shown while the price counts down from the old one: whole thousands on the way, the exact price at the end. */
export function countPrice(oldSom: number | null, newSom: number, q: number): number {
  if (oldSom === null || q >= 1) return newSom;
  return q <= 0 ? oldSom : Math.round((oldSom + (newSom - oldSom) * q) / 1000) * 1000;
}
