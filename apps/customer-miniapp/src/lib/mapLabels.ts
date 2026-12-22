/** Pure anti-overlap label placement engine for dense landmark clusters on the customer map. */

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface LabelInput {
  id: string;
  x: number;
  y: number;
  text: string;
  priority: number;
  /** Measured width of the drawn name; without it the width is estimated from the number of letters. */
  width?: number;
}

export interface PlacedLabel {
  id: string;
  x: number;
  y: number;
  left: number;
  top: number;
  width: number;
  height: number;
  nudged: boolean;
  anchorX: number;
  anchorY: number;
}

export interface LabelLayout {
  mode: 'hidden' | 'dot' | 'label';
  placed: PlacedLabel[];
}

const ICON_R = 14;
const ICON_RESERVE = 15;
const LABEL_H = 22;
const GAP = 4;
const PAD = 3;
const MARGIN = 6;
const VIEWPORT_BUFFER = 48;
const RING_EXTRAS = [18, 36, 56, 78, 102] as const;

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

export function estimateLabelWidth(text: string): number {
  return Math.min(138, Math.max(46, Math.ceil(text.length * 6.8) + 16));
}

/** A name more than this many pixels away from its place is better not shown: it would seem to belong to something else. */
export const NAME_MAX_PX = 24;
export const nameStaysNear = (p: PlacedLabel): boolean => Math.hypot(p.anchorX - p.x, p.anchorY - p.y) <= NAME_MAX_PX;

function insideViewport(r: Rect, vp: { width: number; height: number }): boolean {
  return r.left >= MARGIN && r.top >= MARGIN && r.right <= vp.width - MARGIN && r.bottom <= vp.height - MARGIN;
}

function nearestPerimeterPoint(r: Rect, x: number, y: number): { anchorX: number; anchorY: number } {
  return {
    anchorX: Math.max(r.left, Math.min(r.right, x)),
    anchorY: Math.max(r.top, Math.min(r.bottom, y)),
  };
}

function candidatesFor(x: number, y: number, w: number, h: number): Array<{ left: number; top: number; nudged: boolean }> {
  const list: Array<{ left: number; top: number; nudged: boolean }> = [
    { left: x + ICON_R + GAP, top: y - h / 2, nudged: false },
    { left: x - ICON_R - GAP - w, top: y - h / 2, nudged: false },
    { left: x - w / 2, top: y + ICON_R + GAP, nudged: false },
    { left: x - w / 2, top: y - ICON_R - GAP - h, nudged: false },
    { left: x + ICON_R + 2, top: y - ICON_R - h + 2, nudged: false },
    { left: x + ICON_R + 2, top: y + ICON_R - 2, nudged: false },
    { left: x - ICON_R - w - 2, top: y - ICON_R - h + 2, nudged: false },
    { left: x - ICON_R - w - 2, top: y + ICON_R - 2, nudged: false },
  ];

  for (const extra of RING_EXTRAS) {
    const r = ICON_R + GAP + extra;
    for (let step = 0; step < 12; step++) {
      const a = (step * Math.PI) / 6;
      const cx = x + Math.cos(a) * (r + w * 0.35);
      const cy = y + Math.sin(a) * (r + h * 0.45);
      list.push({ left: cx - w / 2, top: cy - h / 2, nudged: true });
    }
  }
  return list;
}

export function computeLabelLayout(
  items: readonly LabelInput[],
  zoom: number,
  viewport: { width: number; height: number },
  /** Things names must not cover (pins, the minutes bubble). */
  obstacles: readonly Rect[] = [],
): LabelLayout {
  if (zoom < 14) return { mode: 'hidden', placed: [] };
  if (zoom < 15.2) return { mode: 'dot', placed: [] };

  const visible = items.filter(
    it =>
      it.x >= -VIEWPORT_BUFFER &&
      it.y >= -VIEWPORT_BUFFER &&
      it.x <= viewport.width + VIEWPORT_BUFFER &&
      it.y <= viewport.height + VIEWPORT_BUFFER,
  );

  // Reserve all visible icon boxes first so no label can ever cover any landmark's icon.
  const occupied: Rect[] = visible.map(it => ({
    left: it.x - ICON_RESERVE,
    top: it.y - ICON_RESERVE,
    right: it.x + ICON_RESERVE,
    bottom: it.y + ICON_RESERVE,
  }));
  for (const o of obstacles) occupied.push({ left: o.left, top: o.top, right: o.right, bottom: o.bottom });

  const sorted = [...visible].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  const placed: PlacedLabel[] = [];

  for (const it of sorted) {
    const w = it.width ?? estimateLabelWidth(it.text);
    const h = LABEL_H;
    const cands = candidatesFor(it.x, it.y, w, h);

    let chosen: { left: number; top: number; nudged: boolean } | null = null;

    // 1. Inside viewport with zero overlap
    for (const c of cands) {
      const rect: Rect = { left: c.left, top: c.top, right: c.left + w, bottom: c.top + h };
      if (!insideViewport(rect, viewport)) continue;
      if (occupied.some(o => rectsOverlap(rect, o))) continue;
      chosen = c;
      break;
    }

    // 2. Zero overlap even if slightly outside viewport bounds
    if (!chosen) {
      for (const c of cands) {
        const rect: Rect = { left: c.left, top: c.top, right: c.left + w, bottom: c.top + h };
        if (occupied.some(o => rectsOverlap(rect, o))) continue;
        chosen = c;
        break;
      }
    }

    // 3. Fallback: pick candidate with minimum overlap area (never drops the label)
    if (!chosen) {
      let bestArea = Infinity;
      for (const c of cands) {
        const rect: Rect = { left: c.left, top: c.top, right: c.left + w, bottom: c.top + h };
        let area = 0;
        for (const o of occupied) area += overlapArea(rect, o);
        if (area < bestArea) {
          bestArea = area;
          chosen = c;
        }
      }
    }

    const best = chosen ?? cands[0]!;
    const rect: Rect = { left: best.left, top: best.top, right: best.left + w, bottom: best.top + h };
    const { anchorX, anchorY } = nearestPerimeterPoint(rect, it.x, it.y);

    occupied.push({
      left: rect.left - PAD,
      top: rect.top - PAD,
      right: rect.right + PAD,
      bottom: rect.bottom + PAD,
    });

    placed.push({
      id: it.id,
      x: it.x,
      y: it.y,
      left: Math.round(rect.left),
      top: Math.round(rect.top),
      width: w,
      height: h,
      nudged: best.nudged,
      anchorX: Math.round(anchorX),
      anchorY: Math.round(anchorY),
    });
  }

  return { mode: 'label', placed };
}
