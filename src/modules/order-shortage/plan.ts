import { packagingUnits, type PackSize } from '../promotions/rules.js';

/** Pure arithmetic of a changed order (no I/O): which lines go, which come, and what the customer pays or gets back. */
export interface OldLine {
  id: string; productId: string | null; name: string; unitSom: number; baseUnitSom: number | null; quantity: number;
  /** The line is packaging the server added, not a dish. */
  packaging: boolean;
  /** The dish's base packaging, if it has one. */
  packagingProductId: string | null;
}
export interface NewLine { productId: string | null; name: string; unitSom: number; baseUnitSom: number | null; quantity: number }
export interface AddedDish extends NewLine { packagingProductId: string | null }
export interface PackPrice { name: string; unitSom: number; baseUnitSom: number | null }
export interface ChangePlan {
  removeIds: string[]; create: NewLine[]; added: Array<{ name: string; quantity: number }>;
  oldTotalSom: number; newTotalSom: number; diffSom: number;
  /** How much of the difference is the platform's fee hidden in the dish prices. */
  feeDeltaSom: number;
}
export type PlanError = 'NOTHING_LEFT' | 'BAD_LINE' | 'PROMO_ORDER';

const fee = (l: { unitSom: number; baseUnitSom: number | null; quantity: number }): number => (l.baseUnitSom === null ? 0 : (l.unitSom - l.baseUnitSom) * l.quantity);
const cost = (ls: Array<{ unitSom: number; quantity: number }>): number => ls.reduce((s, l) => s + l.unitSom * l.quantity, 0);

export function planChange(input: {
  totalSom: number; lines: OldLine[]; missingIds: string[];
  /** Wanted quantities of the dishes that are still there; a dish not named stays as it is. Only fewer, never more: more is an added dish. */
  quantities: Record<string, number>; add: AddedDish[];
  sizes: Map<string, PackSize[]>; packs: Map<string, PackPrice>;
}): { ok: true; plan: ChangePlan } | { ok: false; error: PlanError } {
  const missing = new Set(input.missingIds);
  const dishes = input.lines.filter(l => !l.packaging);
  const wrap = input.lines.filter(l => l.packaging);
  const byId = new Map(dishes.map(l => [l.id, l]));
  const edits = Object.entries(input.quantities);
  for (const [id, q] of edits) {
    const l = byId.get(id);
    if (!l || missing.has(id) || !Number.isInteger(q) || q < 0 || q > l.quantity) return { ok: false, error: 'BAD_LINE' };
  }
  // A 1+1 order: the free unit belongs to the paid one, so its lines are not edited by hand. The rest can be kept as it is, or the order cancelled.
  const changes = edits.some(([id, q]) => q !== byId.get(id)!.quantity) || input.add.length > 0;
  if (changes && dishes.some(l => l.unitSom === 0)) return { ok: false, error: 'PROMO_ORDER' };

  const kept = dishes.filter(l => !missing.has(l.id)).map(l => ({ l, quantity: input.quantities[l.id] ?? l.quantity }));
  const left = kept.filter(k => k.quantity > 0);
  if (!left.some(k => k.l.unitSom > 0) && input.add.length === 0) return { ok: false, error: 'NOTHING_LEFT' };

  const removeIds = [...dishes.filter(l => missing.has(l.id)).map(l => l.id), ...kept.filter(k => k.quantity !== k.l.quantity).map(k => k.l.id)];
  const create: NewLine[] = kept.filter(k => k.quantity > 0 && k.quantity !== k.l.quantity)
    .map(({ l, quantity }) => ({ productId: l.productId, name: l.name, unitSom: l.unitSom, baseUnitSom: l.baseUnitSom, quantity }));
  for (const a of input.add) create.push({ productId: a.productId, name: a.name, unitSom: a.unitSom, baseUnitSom: a.baseUnitSom, quantity: a.quantity });

  // Packaging follows the dishes. Untouched when the packed portions did not change; without added dishes it can only get cheaper.
  const portions = (ls: Array<{ packagingProductId: string | null; quantity: number }>) => JSON.stringify([...packagingUnits(ls)].sort());
  const now = [...left.map(k => ({ packagingProductId: k.l.packagingProductId, quantity: k.quantity })), ...input.add.map(a => ({ packagingProductId: a.packagingProductId, quantity: a.quantity }))];
  if (portions(dishes) !== portions(now)) {
    const next: NewLine[] = [];
    for (const [id, quantity] of packagingUnits(now, input.sizes)) {
      const was = wrap.find(w => w.productId === id);
      const p = was ?? input.packs.get(id);
      if (p) next.push({ productId: id, name: p.name, unitSom: p.unitSom, baseUnitSom: p.baseUnitSom, quantity });
    }
    if (input.add.length > 0 || cost(next) <= cost(wrap)) {
      // Dishes added to an open order bring a packaging line of their own: several lines of one box are always replaced by the one that is needed now.
      const same = (w: OldLine) => wrap.filter(o => o.productId === w.productId).length === 1 && next.some(x => x.productId === w.productId && x.quantity === w.quantity);
      removeIds.push(...wrap.filter(w => !same(w)).map(w => w.id));
      create.push(...next.filter(x => !wrap.some(w => w.productId === x.productId && same(w))));
    }
  }
  const gone = input.lines.filter(l => removeIds.includes(l.id));
  const diffSom = cost(create) - cost(gone);
  const feeDeltaSom = create.reduce((s, l) => s + fee(l), 0) - gone.reduce((s, l) => s + fee(l), 0);
  return { ok: true, plan: {
    removeIds, create, added: input.add.map(a => ({ name: a.name, quantity: a.quantity })),
    oldTotalSom: input.totalSom, newTotalSom: input.totalSom + diffSom, diffSom, feeDeltaSom,
  } };
}
