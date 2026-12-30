import { FLAT_PRICING, isPricing, priceLines, referenceUnitPrice, type PricedLine } from './fee';
import { containersFor, freeUnits, isPromoDef } from './promo';
import type { CartLine, CartState, LineWeight, PlaceKind, PublicPricing } from './types';
import { fitValue, looseName, piecePrice, stepValue } from './weight';

/** Pure cart logic + tolerant persistence. Prices stored here are only for display: the server re-reads every price at checkout. */
export const MAX_QTY = 30;
export const MAX_LINES = 20;
export const STORAGE_KEY = 'ds.cart.v1';

export const emptyCart = (pricing?: PublicPricing): CartState => ({ restaurantId: null, restaurantName: null, lines: [], ...(pricing ? { pricing } : {}) });

export type CartAction =
  | { type: 'add'; restaurantId: string; restaurantName: string; restaurantKind?: PlaceKind | undefined; product: { id: string; name: string; priceSom: number; packaging?: CartLine['packaging']; description?: string | null; oldPriceSom?: number | null; imageUrl?: string | null } }
  /** A good sold by weight: puts the asked piece in the cart, or changes the one that is there. product.priceSom = the price of 1 kg. */
  | { type: 'weigh'; restaurantId: string; restaurantName: string; restaurantKind?: PlaceKind | undefined; product: { id: string; name: string; packaging?: CartLine['packaging']; description?: string | null; imageUrl?: string | null }; weight: LineWeight }
  | { type: 'inc'; productId: string }
  | { type: 'dec'; productId: string }
  | { type: 'remove'; productId: string }
  | { type: 'pricing'; pricing: PublicPricing }
  /** The restaurant's menu as it is now: its 1+1 offers and the packaging of each dish (keeps the cart's extra lines in step with the server). */
  | { type: 'catalog'; restaurantId: string; promos: NonNullable<CartState['promos']>; packaging: Record<string, CartLine['packaging']>; details?: Record<string, { description: string | null; oldPriceSom: number | null; imageUrl?: string | null }> }
  /** unitSom here is the restaurant's own price (the server's baseUnitSom). */
  | { type: 'reprice'; lines: Array<{ productId: string; unitSom: number; /** A weighed good: the price of 1 kg now. */ kgSom?: number | undefined }> }
  | { type: 'drop'; productIds: string[] }
  | { type: 'clear' };

/** A piece of a weighed good as a cart line: one unit at the price of the piece, so everything that adds lines up stays as it is. */
const weighed = (l: CartLine, weight: LineWeight): CartLine => ({ ...l, weight, quantity: 1, priceSom: piecePrice(weight) });
/** One step less; at the smallest piece the line goes away. */
const lighter = (l: CartLine, w: LineWeight): CartLine[] => { const value = stepValue(w, -1); return value === null ? [] : [weighed(l, { ...w, value })]; };

export function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case 'add': {
      // One restaurant per order: adding from another restaurant starts a fresh cart (the UI asks the customer first).
      const base: CartState = state.restaurantId === action.restaurantId ? state : { ...emptyCart(state.pricing), restaurantId: action.restaurantId, restaurantName: action.restaurantName, ...(action.restaurantKind ? { restaurantKind: action.restaurantKind } : {}) };
      const existing = base.lines.find(l => l.productId === action.product.id);
      if (existing) return { ...base, lines: base.lines.map(l => (l.productId === existing.productId ? { ...l, quantity: Math.min(MAX_QTY, l.quantity + 1) } : l)) };
      if (base.lines.length >= MAX_LINES) return base;
      return { ...base, lines: [...base.lines, { productId: action.product.id, name: action.product.name, priceSom: action.product.priceSom, quantity: 1, ...(action.product.packaging ? { packaging: action.product.packaging } : {}), ...(action.product.description !== undefined ? { description: action.product.description } : {}), ...(action.product.oldPriceSom !== undefined ? { oldPriceSom: action.product.oldPriceSom } : {}), ...(action.product.imageUrl !== undefined ? { imageUrl: action.product.imageUrl } : {}) }] };
    }
    case 'weigh': {
      const base: CartState = state.restaurantId === action.restaurantId ? state : { ...emptyCart(state.pricing), restaurantId: action.restaurantId, restaurantName: action.restaurantName, ...(action.restaurantKind ? { restaurantKind: action.restaurantKind } : {}) };
      const { id, name, ...rest } = action.product;
      const line: CartLine = weighed({ ...rest, productId: id, name: looseName(name), priceSom: 0, quantity: 1 }, { ...action.weight, value: fitValue(action.weight) });
      if (base.lines.some(l => l.productId === id)) return { ...base, lines: base.lines.map(l => (l.productId === id ? line : l)) };
      return base.lines.length >= MAX_LINES ? base : { ...base, lines: [...base.lines, line] };
    }
    case 'inc':
      return { ...state, lines: state.lines.map(l => (l.productId === action.productId && l.weight ? weighed(l, { ...l.weight, value: stepValue(l.weight, 1)! }) : l.productId === action.productId ? { ...l, quantity: Math.min(MAX_QTY, l.quantity + 1) } : l)) };
    case 'dec': {
      const lines = state.lines.flatMap(l => (l.productId !== action.productId ? [l] : l.weight ? lighter(l, l.weight) : l.quantity > 1 ? [{ ...l, quantity: l.quantity - 1 }] : []));
      return lines.length ? { ...state, lines } : emptyCart(state.pricing);
    }
    case 'remove': {
      const lines = state.lines.filter(l => l.productId !== action.productId);
      return lines.length ? { ...state, lines } : emptyCart(state.pricing);
    }
    case 'pricing':
      return JSON.stringify(state.pricing) === JSON.stringify(action.pricing) ? state : { ...state, pricing: action.pricing };
    case 'catalog': {
      if (state.restaurantId !== action.restaurantId) return state;
      const lines = state.lines.map(l => {
        const pk = action.packaging[l.productId] ?? null;
        const d = action.details?.[l.productId];
        const samePk = JSON.stringify(l.packaging ?? null) === JSON.stringify(pk);
        const sameDetails = !d || (l.description === d.description && l.oldPriceSom === d.oldPriceSom && (d.imageUrl === undefined || l.imageUrl === d.imageUrl));
        if (samePk && sameDetails) return l;
        const { packaging: _old, ...rest } = l;
        return { ...rest, ...(pk ? { packaging: pk } : {}), ...(d ? { description: d.description, oldPriceSom: d.oldPriceSom, ...(d.imageUrl !== undefined ? { imageUrl: d.imageUrl } : {}) } : {}) };
      });
      const same = JSON.stringify(state.promos ?? []) === JSON.stringify(action.promos) && lines.every((l, i) => l === state.lines[i]);
      return same ? state : { ...state, lines, promos: action.promos };
    }
    case 'reprice': {
      const now = new Map(action.lines.map(l => [l.productId, l]));
      return { ...state, lines: state.lines.map(l => {
        const n = now.get(l.productId);
        return n ? { ...l, priceSom: n.unitSom, ...(l.weight && n.kgSom ? { weight: { ...l.weight, kgSom: n.kgSom } } : {}) } : l;
      }) };
    }
    case 'drop': {
      const lines = state.lines.filter(l => !action.productIds.includes(l.productId));
      return lines.length ? { ...state, lines } : emptyCart(state.pricing);
    }
    case 'clear':
      return emptyCart(state.pricing);
  }
}

/** The menu's side of the cart: 1+1 offers, packaging, and the description / earlier price of every dish (display only). */
export function catalogAction(menu: {
  restaurant: { id: string };
  products: Array<{ id: string; description?: string | null; oldPriceSom?: number | null; imageUrl?: string | null; packaging?: CartLine['packaging'] }>;
  promotions?: Array<{ id: string; maxFreePerOrder: number | null; productIds: string[] }>;
}): Extract<CartAction, { type: 'catalog' }> {
  return {
    type: 'catalog', restaurantId: menu.restaurant.id,
    promos: (menu.promotions ?? []).map(p => ({ id: p.id, maxFreePerOrder: p.maxFreePerOrder, productIds: p.productIds })),
    packaging: Object.fromEntries(menu.products.map(p => [p.id, p.packaging ?? null])),
    details: Object.fromEntries(menu.products.map(p => [p.id, { description: p.description ?? null, oldPriceSom: p.oldPriceSom ?? null, imageUrl: p.imageUrl ?? null }])),
  };
}

export const cartCount = (c: CartState): number => c.lines.reduce((n, l) => n + l.quantity, 0);
/**
 * What the customer sees and pays for this cart: every dish at its current price (service fee included), the packaging lines ("soboy idishi", one per unit of
 * a dish that has it), the free units of a 1+1 offer, the total, and how much the basket saved. `lines` are the dishes the customer picked (quantity = picked;
 * freeQty of them are free, subtotalSom counts only the paid ones). `pricing` is the effective model: an order with a free unit has its platform line waived.
 */
export interface CartView {
  lines: Array<CartLine & PricedLine & { freeQty: number; wasSom: number }>;
  /** Packaging the server adds (the customer cannot remove it). sized = picked by the number of portions, not one per dish unit. */
  extras: Array<{ productId: string; name: string; quantity: number; unitSom: number; subtotalSom: number; sized: boolean; imageUrl: string | null }>;
  baseTotalSom: number; dishesSom: number; totalSom: number; savedSom: number;
  /** Menu value of the free units (what the 1+1 offer saves the customer). */
  promoSavedSom: number;
  /** What the dishes' earlier (crossed-out) prices save on top of savedSom, for the paid units. */
  dealSavedSom: number;
  pricing: PublicPricing;
}
export function cartView(c: CartState): CartView {
  const stored = c.pricing ?? FLAT_PRICING;
  const free = freeUnits(c.lines.filter(l => !l.weight).map(l => ({ productId: l.productId, baseUnitSom: l.priceSom, quantity: l.quantity })), (c.promos ?? []).map(p => ({ ...p })));
  const freeCount = [...free.values()].reduce((n, q) => n + q, 0);
  const pricing: PublicPricing = freeCount > 0 && stored.mode === 'LINE' && !stored.lineWaived ? { ...stored, lineWaived: true } : stored;
  const packList = packagingLines(c.lines);
  const paidDishes = c.lines.map(l => ({ priceSom: l.priceSom, quantity: l.quantity - (free.get(l.productId) ?? 0) }));
  const r = priceLines([...paidDishes, ...packList.map(p => ({ priceSom: p.priceSom, quantity: p.quantity }))], pricing);
  // An empty cart has no platform line (priceLines checks the number of lines it was given, which is never 0 here once the cart has lines).
  const lines = c.lines.map((l, i) => {
    const priced = r.lines[i]!;
    const earlier = l.oldPriceSom && l.oldPriceSom > l.priceSom ? referenceUnitPrice(l.oldPriceSom, pricing) : 0;
    return { ...l, ...priced, freeQty: free.get(l.productId) ?? 0, wasSom: Math.max(priced.referenceSom, priced.unitSom, earlier) };
  });
  return {
    lines,
    extras: packList.map((p, i) => ({ productId: p.id, name: p.name, quantity: p.quantity, sized: p.sized, imageUrl: p.imageUrl, unitSom: r.lines[c.lines.length + i]!.unitSom, subtotalSom: r.lines[c.lines.length + i]!.subtotalSom })),
    baseTotalSom: r.baseTotalSom, dishesSom: r.dishesSom, totalSom: r.totalSom, savedSom: r.savedSom,
    dealSavedSom: lines.reduce((n, l) => n + (l.wasSom - Math.max(l.referenceSom, l.unitSom)) * (l.quantity - l.freeQty), 0),
    promoSavedSom: c.lines.reduce((n, l) => n + (free.get(l.productId) ?? 0) * l.priceSom, 0),
    pricing,
  };
}
export const cartTotal = (c: CartState): number => cartView(c).totalSom;

/**
 * The packaging lines the server adds for these dishes: every dish unit is one portion of its packaging (dishes sharing a packaging are summed).
 * Without sizes: one unit per portion. With sizes: the containers containersFor picks (the same rule and fixtures as the server).
 */
export function packagingLines(lines: CartLine[]): Array<{ id: string; name: string; priceSom: number; quantity: number; sized: boolean; imageUrl: string | null }> {
  const groups = new Map<string, { packaging: NonNullable<CartLine['packaging']>; portions: number }>();
  for (const l of lines) if (l.packaging) {
    const cur = groups.get(l.packaging.id);
    groups.set(l.packaging.id, { packaging: cur?.packaging ?? l.packaging, portions: (cur?.portions ?? 0) + l.quantity });
  }
  const out = new Map<string, { id: string; name: string; priceSom: number; quantity: number; sized: boolean; imageUrl: string | null }>();
  const add = (id: string, name: string, priceSom: number, quantity: number, sized: boolean, imageUrl: string | null) => {
    const cur = out.get(id);
    out.set(id, { id, name, priceSom, quantity: (cur?.quantity ?? 0) + quantity, sized, imageUrl });
  };
  for (const { packaging: p, portions } of groups.values()) {
    if (!p.sizes?.length) { add(p.id, p.name, p.priceSom, portions, false, null); continue; }
    for (const [id, q] of containersFor(portions, p.sizes)) { const s = p.sizes.find(x => x.id === id)!; add(id, s.name, s.priceSom, q, true, s.imageUrl ?? null); }
  }
  return [...out.values()];
}
/** The restaurant's own prices added up (drives the progress bar). */
export const cartBase = (c: CartState): number => c.lines.reduce((n, l) => n + l.priceSom * l.quantity, 0);
export const qtyOf = (c: CartState, productId: string): number => c.lines.find(l => l.productId === productId)?.quantity ?? 0;

const isWeight = (w: LineWeight | null): boolean => !!w && (w.by === 'g' || w.by === 's') && [w.value, w.kgSom, w.minGrams].every(n => Number.isSafeInteger(n) && n > 0);
const isLine = (x: unknown): x is CartLine => {
  const l = x as CartLine;
  return !!l && typeof l.productId === 'string' && typeof l.name === 'string' && Number.isSafeInteger(l.priceSom) && l.priceSom >= 0
    && Number.isSafeInteger(l.quantity) && l.quantity >= 1 && l.quantity <= MAX_QTY
    && (l.description == null || typeof l.description === 'string') && (l.oldPriceSom == null || Number.isSafeInteger(l.oldPriceSom)) && (l.imageUrl == null || typeof l.imageUrl === 'string')
    && (l.weight === undefined || isWeight(l.weight))
    && (l.packaging == null || (typeof l.packaging.id === 'string' && typeof l.packaging.name === 'string' && Number.isSafeInteger(l.packaging.priceSom) && l.packaging.priceSom >= 0
      && (l.packaging.sizes === undefined || (Array.isArray(l.packaging.sizes) && l.packaging.sizes.every(s => !!s && typeof s.id === 'string' && typeof s.name === 'string'
        && Number.isSafeInteger(s.priceSom) && s.priceSom >= 0 && Number.isSafeInteger(s.capacity) && s.capacity >= 1 && (s.imageUrl == null || typeof s.imageUrl === 'string'))))));
};

/** Storage may be missing, full, blocked or corrupted (Telegram webviews, private mode). Anything unusable becomes an empty cart. */
export function loadCart(storage: Pick<Storage, 'getItem'> | null | undefined): CartState {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return emptyCart();
    const parsed = JSON.parse(raw) as Partial<CartState>;
    if (typeof parsed.restaurantId !== 'string' || !Array.isArray(parsed.lines)) return emptyCart();
    const lines = parsed.lines.filter(isLine).slice(0, MAX_LINES);
    return lines.length ? { restaurantId: parsed.restaurantId, restaurantName: typeof parsed.restaurantName === 'string' ? parsed.restaurantName : null, ...(parsed.restaurantKind === 'SHOP' ? { restaurantKind: 'SHOP' as const } : {}), lines, ...(isPricing(parsed.pricing) ? { pricing: parsed.pricing } : {}), ...(Array.isArray(parsed.promos) && parsed.promos.every(isPromoDef) ? { promos: parsed.promos } : {}) } : emptyCart();
  } catch { return emptyCart(); }
}

export function saveCart(storage: Pick<Storage, 'setItem' | 'removeItem'> | null | undefined, cart: CartState): void {
  try {
    if (!cart.lines.length) storage?.removeItem(STORAGE_KEY);
    else storage?.setItem(STORAGE_KEY, JSON.stringify(cart));
  } catch { /* quota / blocked: the cart simply is not remembered */ }
}
