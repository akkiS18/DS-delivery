import { WHOLE_REFUND } from '../refunds/workflow.js';
import { canAskShortage } from '../order-shortage/service.js';
import { shortageSelect, shortageView } from '../order-shortage/state.js';
import { effectiveTotalSom, shortageOpen } from '../order-shortage/state.js';
import { Prisma, type OrderStatus } from '@prisma/client';
import { z } from 'zod';
import { db } from '../../lib/db.js';
import type { PaymentEngineV3 } from '../payment/engine.js';
import { acceptOrder, rejectOrder, validateSnapshot, REJECT_REASONS, type SnapshotProblem } from '../restaurant/acceptance.js';
import { takeStaffAction } from '../restaurant/service.js';
import { isValidPrepMinutes } from '../restaurant/workflow.js';
import { cancelCashOrder, decideRefund, requestCancellation } from '../refunds/service.js';
import type { StoredReceipt } from '../refunds/receipts.js';
import { REJECT_REASONS as REFUND_REJECT_REASONS, RESTAURANT_REASONS } from '../refunds/workflow.js';
import { taxiStage } from '../taxi/workflow.js';
import { beforeCursor, cursorParam, encodeCursor } from '../../lib/cursor.js';
import { ADDITION_SEEN_MS, acknowledgeAdditions, additionWaiting, kitchenName } from '../orders/additions.js';
import { rescheduleTaxiForPrep } from '../taxi/service.js';
import { completeSelfDelivery } from '../orders/self-delivery.js';
import { completePickup } from '../orders/pickup.js';
import { autoStartPreparing } from './auto.js';
import { applyDemoAction, demoAllowedActions } from './demo.js';
import { CARD_MANUAL, CASH_PENDING, RESTAURANT_CHECK, isPaymentCleared } from '../payment/status.js';
import { acceptCashOrder, rejectCashOrder } from '../restaurant/cash.js';
import { confirmRestaurantCheckedPayment, rejectRestaurantCheckedOrder } from '../restaurant/manual-payment.js';
import { courierArrival, type Arrival } from '../courier/arrival.js';
import { isProdRealMode } from '../courier/test-order.js';

/** Same buckets the Android tabs use. */
export const FILTERS = {
  // Stage 6F: "new" = paid-or-paying-and-needs-the-restaurant: legacy waiting orders, a payment signal awaiting the restaurant's bank
  // check, and a confirmed payment whose automatic start did not happen. Unpaid orders (PAYMENT_PENDING) are not announced.
  incoming: ['WAITING_RESTAURANT', 'PAYMENT_MATCHED_UNVERIFIED', 'PAYMENT_CONFIRMED'],
  inProgress: ['WAITING_CUSTOMER_CONSENT', 'PAYMENT_PENDING', 'ACCEPTED',
    'PREPARING', 'TAXI_REQUESTED', 'DRIVER_ASSIGNED', 'DELIVERY_ASSUMED', 'CANCELLATION_REQUESTED'],
  // Everything that is (about to be) cooked. Used by the app's new-order poll: an order enters it when it becomes payable-and-actionable
  // or starts cooking automatically, which is the moment the kitchen should hear about it.
  toCook: ['WAITING_RESTAURANT', 'PAYMENT_MATCHED_UNVERIFIED', 'PAYMENT_CONFIRMED', 'PREPARING'],
  ready: ['READY'],
  history: ['COMPLETED', 'RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED', 'PAYMENT_EXPIRED', 'CUSTOMER_CANCELLED', 'CANCELLED', 'FAILED'],
} as const satisfies Record<string, readonly OrderStatus[]>;

/**
 * The restaurant app's work-queue tabs (older apps keep using the buckets above). Every order lands in exactly one of them:
 *  - new:     the kitchen has to act: a payment to verify, a failed automatic start, or a paid order cooking by itself whose
 *             "ready in N minutes" nobody has chosen yet (this is what a freshly paid order looks like after the automatic start);
 *  - cooking: being cooked and the time was chosen;
 *  - waiting: not for the kitchen yet or any more (unpaid, taxi on its way, cancellation asked) - kept visible, never announced.
 * `ready` and `history` are the buckets above.
 */
// A cash order nobody has accepted yet is the kitchen's job too (the bell rings for it); it is PAYMENT_PENDING, which the other tabs would call unpaid.
const CASH_PENDING_WHERE: Prisma.OrderWhereInput = { status: 'PAYMENT_PENDING', payment: { is: { method: 'CASH', status: CASH_PENDING } } };
// "Shirin" mode: the customer was shown the restaurant's own card and the restaurant checks the money itself. The order reaches the kitchen before the
// payment is confirmed (the tap on "To'lovni tasdiqlash" is the check), so it rings the bell like a cash order and is not "unpaid, waiting".
const MANUAL_CHECK_WHERE: Prisma.OrderWhereInput = { status: 'PAYMENT_PENDING', payment: { is: { method: CARD_MANUAL, status: RESTAURANT_CHECK } } };
const NEW_WHERE: Prisma.OrderWhereInput = { OR: [{ status: { in: [...FILTERS.incoming] } }, { status: 'PREPARING', prepChosenMinutes: null }, CASH_PENDING_WHERE, MANUAL_CHECK_WHERE] };
const COOKING_WHERE: Prisma.OrderWhereInput = { status: 'PREPARING', prepChosenMinutes: { not: null } };
export const WAITING_STATUSES = ['WAITING_CUSTOMER_CONSENT', 'PAYMENT_PENDING', 'ACCEPTED', 'TAXI_REQUESTED', 'DRIVER_ASSIGNED', 'DELIVERY_ASSUMED', 'CANCELLATION_REQUESTED'] as const satisfies readonly OrderStatus[];

/** Orders that need a human decision outside the kitchen queue (unverified/confirmed ones are already in `new`). Counted and listed with the same rule. */
const ATTENTION_WHERE: Prisma.OrderWhereInput = { OR: [
  { status: 'CANCELLATION_REQUESTED' },
  { status: { in: ['PREPARING', 'READY'] }, taxiDispatches: { some: { status: { in: ['NEEDS_HELP', 'CANCELLATION_PENDING', 'DECLINED'] } } } },
  // Owner decision 2026-11-22: the restaurant only agrees or refuses (REQUESTED); sending the money back is the administrator's job, so an approved
  // or disputed refund is no longer the restaurant's to look at.
  { refundRequests: { some: { status: 'REQUESTED' } } },
] };

function filterWhere(filter: z.output<typeof listQuerySchema>['filter']): Prisma.OrderWhereInput {
  switch (filter) {
    case 'all': return {};
    case 'new': return NEW_WHERE;
    case 'cooking': return COOKING_WHERE;
    case 'waiting': return { AND: [{ status: { in: [...WAITING_STATUSES] } }, { NOT: CASH_PENDING_WHERE }, { NOT: MANUAL_CHECK_WHERE }] };
    case 'attention': return ATTENTION_WHERE;
    default: return { status: { in: [...FILTERS[filter]] } };
  }
}

export const listQuerySchema = z.object({
  filter: z.enum(['all', 'incoming', 'inProgress', 'toCook', 'ready', 'history', 'new', 'cooking', 'waiting', 'attention']).default('all'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  /** Opaque keyset cursor (the previous page's nextCursor). */
  cursor: cursorParam.optional(),
}).strict();

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
/** Optional everywhere: when omitted the restaurant's default (Restaurant.defaultPrepMinutes) is used. */
const prepSchema = z.number().int().refine(isValidPrepMinutes, 'prepMinutes').optional();
const expected = z.string().regex(/^[A-Z_]{3,40}$/).optional();
export const acceptBodySchema = z.object({ prepMinutes: prepSchema, expectedStatus: expected }).strict();
export const rejectBodySchema = z.object({ reason: z.enum(REJECT_REASONS), expectedStatus: expected }).strict();
export const preparingBodySchema = z.object({ prepMinutes: prepSchema, expectedStatus: expected }).strict();
/** `delivery: SELF` = the restaurant brings it itself (only when the customer allowed walking delivery); omitted = taxi, as before. */
export const readyBodySchema = z.object({ delivery: z.enum(['TAXI', 'SELF']).optional(), expectedStatus: expected }).strict();
export const selfDeliveredBodySchema = z.object({ expectedStatus: expected }).strict();
export const pickedUpBodySchema = z.object({ expectedStatus: expected }).strict();
/** Owner decision 2026-10-27: nobody is asked "ready in N minutes" any more. SET_PREP_TIME stays as the kitchen's one-tap acknowledgement of a paid order
 *  (it silences the bell and moves the order to "cooking"); `minutes` is optional and older apps may still send it. */
export const PREP_CHOICE_MIN = 5;
export const PREP_CHOICE_MAX = 60;
export const prepTimeBodySchema = z.object({ minutes: z.number().int().min(PREP_CHOICE_MIN).max(PREP_CHOICE_MAX).optional(), expectedStatus: expected }).strict();
/** The explicit staff statement that the money is really on the restaurant's bank account. */
export const verifyBodySchema = z.object({ confirmReceived: z.literal(true), expectedStatus: expected }).strict();
export const cancelBodySchema = z.object({ reason: z.enum(RESTAURANT_REASONS), note: z.string().trim().max(300).optional(), expectedStatus: expected }).strict();
export const refundDecisionBodySchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']), rejectReason: z.enum(REFUND_REJECT_REASONS).optional(), expectedStatus: expected,
}).strict().refine(b => b.decision === 'APPROVE' || b.rejectReason !== undefined, { message: 'rejectReason' });
/** The refund receipt photo is the raw request body; only the optimistic-concurrency hint travels in the query. */
export const refundReceiptQuerySchema = z.object({ expectedStatus: expected }).strict();
export const orderIdSchema = idSchema;

export type OrderAction = 'ACCEPT' | 'REJECT' | 'VERIFY_PAYMENT' | 'START_PREPARING' | 'MARK_READY' | 'SET_PREP_TIME'
  | 'CANCEL_ORDER' | 'REFUND_APPROVE' | 'REFUND_REJECT' | 'REFUND_SENT' | 'SELF_DELIVERED' | 'PICKED_UP';

const OPEN_REFUND = ['REQUESTED', 'APPROVED', 'SENT', 'DISPUTED'];

const detailSelect = {
  id: true, code: true, status: true, totalSom: true, fareOnCardSom: true, serviceFeeSom: true, createdAt: true, estimatedPrepMinutes: true, prepMinutes: true, prepChosenMinutes: true,
  addressText: true, phoneSnapshot: true, paymentIsTest: true, createdViaBot: true, isDemo: true, rejectReason: true,
  deliveryPreference: true, deliveryMode: true, selfDeliveredAt: true, pickedUpAt: true, courierDeliveredAt: true, courierFeeSom: true, deliveryLat: true, deliveryLng: true,
  restaurantDeadlineAt: true, acceptedAt: true, paymentVerifiedAt: true, preparingStartedAt: true, readyAt: true,
  restaurantId: true,
  restaurant: { select: { defaultPrepMinutes: true, isPaused: true, pickupLat: true, pickupLng: true } },
  customer: { select: { displayName: true } },
  taxiCompany: { select: { name: true } },
  items: { where: { supersededAt: null }, select: { id: true, productId: true, name: true, unitSom: true, baseUnitSom: true, quantity: true, subtotalSom: true, grams: true, askedSom: true, product: { select: { isPackaging: true } }, addition: { select: { acknowledgedAt: true } } } },
  additions: { select: { acknowledgedAt: true } },
  shortages: shortageSelect,
  payment: { select: { number: true, status: true, method: true, expiresAt: true, isTest: true, amountTiyin: true, assignedAt: true, matchedAt: true, matchedTransactionId: true, card: { select: { last4: true } } } },
  taxiDispatches: { orderBy: { attemptNo: 'desc' }, take: 1, select: {
    status: true, attemptNo: true, acceptedAt: true, dispatchedAt: true, deliveredAt: true, taxiCompany: { select: { name: true } },
  } },
  courierDeliveries: { orderBy: { createdAt: 'desc' }, take: 1, select: {
    status: true, assignedAt: true, pickedUpAt: true, deliveredAt: true, courierId: true, transport: true, assignedLat: true, assignedLng: true,
    courier: { select: { name: true, phone: true, lastLat: true, lastLng: true, lastLocationAt: true } },
  } },
  refundRequests: { where: WHOLE_REFUND, orderBy: { number: 'desc' }, take: 1, select: {
    id: true, number: true, kind: true, status: true, reasonCode: true, requestedByType: true, paidAmountTiyin: true,
    approvedAmountTiyin: true, bankReference: true, receiptKey: true, sentAt: true, rejectReason: true, requestedAt: true,
  } },
} satisfies Prisma.OrderSelect;
type Row = Prisma.OrderGetPayload<{ select: typeof detailSelect }>;

/**
 * The restaurant app (already installed) knows a fixed list of payment statuses and shows anything else as "Noma'lum". A restaurant-checked payment that
 * waits for the restaurant is shown to it as the status it already understands ("Kutilmoqda"); the real status stays in the database and in allowedActions.
 */
export const appPaymentStatus = (status: string): string => (status === RESTAURANT_CHECK ? 'AWAITING' : status);

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const som = (t: bigint): number => Number(t / 100n);

/** Facts only the detail view computes (they need extra queries). */
export interface Extras {
  incoming: { source: string; amountTiyin: bigint; occurredAt: Date; receivedAt: Date; trustedSender: boolean; cardLast4: string; minutePrecision: boolean; status: string } | null;
  menuProblems: SnapshotProblem[];
  /** The courier on the way to the restaurant; null = nobody is, or his place is not known now. */
  arrival?: Arrival | null;
}
const NO_EXTRAS: Extras = { incoming: null, menuProblems: [] };

type ActionInput = Pick<Row, 'status' | 'createdViaBot' | 'restaurantDeadlineAt'> & {
  /** Optional so older callers keep compiling: an admin "sinov" order has its own two actions (restaurant-orders/demo.ts). */
  isDemo?: boolean;
  paymentStatus: string | null; paymentMethod?: string | null; refund: { status: string } | null; paymentIsTest: boolean;
  /** Optional so older callers keep compiling: only 'SELF' and 'PICKUP' matter. */
  deliveryMode?: string;
  /** "A dish ran out": while the customer decides (or pays the difference) the kitchen can neither accept nor finish the order. */
  shortages?: Array<{ status: string }>;
  /** Dishes were added to the order: the kitchen first says "Qabul qildim" to them, only then "Tayyor". */
  additions?: Array<{ acknowledgedAt: Date | null }>;
};

/** What the app may offer. The server re-checks every transition; this only drives which buttons are shown.
 *  VERIFY_PAYMENT is offered only for a matched-but-unverified payment and still needs an explicit confirmation. */
export function allowedActions(o: ActionInput, extras: Pick<Extras, 'menuProblems'> = NO_EXTRAS, now = new Date()): OrderAction[] {
  if (!o.createdViaBot) return [];
  if (o.isDemo) return demoAllowedActions(o.status);
  const actions: OrderAction[] = [];
  if (o.shortages?.some(s => s.status === 'PAYING')) return [];
  if (o.shortages?.some(s => s.status === 'ASKED')) return o.status === 'PAYMENT_PENDING' ? ['REJECT'] : ['CANCEL_ORDER'];
  const openRefund = o.refund && OPEN_REFUND.includes(o.refund.status) ? o.refund.status : null;
  if (o.status === 'WAITING_RESTAURANT') {
    // Legacy/rollback only: orders created before 6F (or with RESTAURANT_MANUAL_ACCEPTANCE=true). With a stale price or a missing
    // product only rejection is possible - price proposals no longer exist.
    const open = Boolean(o.restaurantDeadlineAt && o.restaurantDeadlineAt > now);
    if (open && extras.menuProblems.length === 0) actions.push('ACCEPT');
    actions.push('REJECT');
  } else if (o.status === 'PAYMENT_PENDING' && o.paymentMethod === 'CASH' && o.paymentStatus === CASH_PENDING) {
    // Cash on delivery: the restaurant decides (the same two buttons as the legacy accept-first flow).
    actions.push('ACCEPT', 'REJECT');
  } else if (o.status === 'PAYMENT_PENDING' && o.paymentMethod === CARD_MANUAL && o.paymentStatus === RESTAURANT_CHECK) {
    // "Shirin" mode: the restaurant looks at its own bank balance. Confirm = the money arrived (cooking starts); reject = it did not.
    actions.push('VERIFY_PAYMENT', 'REJECT');
  } else if (o.status === 'PAYMENT_MATCHED_UNVERIFIED' && o.paymentStatus === 'MATCHED_UNVERIFIED') {
    actions.push('VERIFY_PAYMENT');
  } else if (o.status === 'PAYMENT_CONFIRMED' && isPaymentCleared(o.paymentStatus) && !openRefund) {
    actions.push('START_PREPARING', 'CANCEL_ORDER');
  } else if (o.status === 'PREPARING' && isPaymentCleared(o.paymentStatus) && !openRefund) {
    actions.push('SET_PREP_TIME', ...(o.additions?.some(a => !a.acknowledgedAt) ? [] : ['MARK_READY' as const]), 'CANCEL_ORDER');
  } else if (o.status === 'READY' && o.deliveryMode === 'SELF' && isPaymentCleared(o.paymentStatus) && !openRefund) {
    // Self delivery: no taxi operator will ever confirm it, so the restaurant reports it delivered.
    actions.push('SELF_DELIVERED');
  } else if (o.status === 'READY' && o.deliveryMode === 'PICKUP' && isPaymentCleared(o.paymentStatus) && !openRefund) {
    // Pickup: the customer came for it; only the restaurant can say it was handed over ("Mijozga berildi").
    actions.push('PICKED_UP');
  }
  if (openRefund === 'REQUESTED') actions.push('REFUND_APPROVE', 'REFUND_REJECT');
  // REFUND_SENT is never offered any more (owner decision 2026-11-22): the administrator sends every refund (admin-refunds).
  return actions;
}

/** Orders the restaurant has to look at because automation cannot or must not decide. Highest priority first. */
export function attentionCodes(o: Row, extras: Extras): string[] {
  const out: string[] = [];
  const refund = o.refundRequests[0];
  const taxi = o.taxiDispatches[0];
  if (o.status === 'PAYMENT_MATCHED_UNVERIFIED' || (o.status === 'PAYMENT_PENDING' && o.payment?.method === CARD_MANUAL && o.payment.status === RESTAURANT_CHECK)) out.push('VERIFY_PAYMENT');
  if (o.status === 'CANCELLATION_REQUESTED' || refund?.status === 'REQUESTED') out.push('CANCELLATION_REQUESTED');
  if (o.status === 'PAYMENT_CONFIRMED') out.push('AUTO_START_FAILED');
  if (extras.menuProblems.length) out.push('MENU_PROBLEM');
  if (taxi && taxiStage(taxi.status) === 'NEEDS_HELP' && ['PREPARING', 'READY'].includes(o.status)) out.push('TAXI_NEEDS_HELP');
  return out;
}

/** Server-time based preparation clock. The client must compute remaining time as `estimatedReadyAt - serverNow`, adding its own
 *  elapsed time since the response, so a wrong phone clock cannot produce a wrong countdown or a wrong "overdue" figure. */
export function prepClock(o: Pick<Row, 'status' | 'preparingStartedAt' | 'prepMinutes' | 'estimatedPrepMinutes' | 'readyAt'> & { prepChosenMinutes?: number | null; restaurant: { defaultPrepMinutes: number } }, now: Date) {
  const minutes = o.prepMinutes ?? o.estimatedPrepMinutes ?? o.restaurant.defaultPrepMinutes;
  const startedAt = o.preparingStartedAt;
  const estimatedReadyAt = startedAt ? new Date(startedAt.getTime() + minutes * 60_000) : null;
  const cooking = o.status === 'PREPARING' && estimatedReadyAt !== null;
  const remainingSeconds = cooking ? Math.ceil((estimatedReadyAt.getTime() - now.getTime()) / 1000) : null;
  return {
    minutes, startedAt: iso(startedAt), estimatedReadyAt: iso(estimatedReadyAt), readyAt: iso(o.readyAt),
    /** What the restaurant chose after the payment ("ready in N minutes"); null = not chosen yet, the app asks while the order is cooking. */
    chosenMinutes: o.prepChosenMinutes ?? null,
    /** Positive while time is left, negative once overdue; null when the order is not being cooked. */
    remainingSeconds,
    overdueMinutes: remainingSeconds !== null && remainingSeconds < 0 ? Math.floor(-remainingSeconds / 60) : 0,
    isOverdue: remainingSeconds !== null && remainingSeconds < 0,
  };
}

export function orderView(o: Row, extras: Extras = NO_EXTRAS, now = new Date()) {
  const refund = o.refundRequests[0] ?? null;
  const taxi = o.taxiDispatches[0];
  const c = o.courierDeliveries[0] ?? null;
  const cAssigned = c !== null && ['ASSIGNED', 'PICKED_UP', 'DELIVERED', 'NO_SHOW'].includes(c.status);
  return {
    serverNow: now.toISOString(),
    prep: prepClock(o, now),
    id: o.id, code: o.code, status: o.status, totalSom: effectiveTotalSom(o), createdAt: o.createdAt.toISOString(),
    estimatedPrepMinutes: o.estimatedPrepMinutes ?? o.prepMinutes,
    /** Pre-selected preparation time for accept / start: the restaurant default (override is optional). */
    defaultPrepMinutes: o.estimatedPrepMinutes ?? o.restaurant.defaultPrepMinutes,
    // The restaurant sees its OWN menu prices; what the customer pays is the sum of these plus the platform's service share (totalSom, which is also
    // the amount to look for on the card). Legacy/FLAT orders: serviceFeeSom is 0 and the lines are the prices as before.
    items: o.items.map(({ id, name, unitSom, baseUnitSom, quantity, subtotalSom, grams, askedSom, product, addition }) => ({ id, packaging: product?.isPackaging ?? false, ...(grams ? { grams, askedSom } : {}), ...(baseUnitSom === null
      ? { name: kitchenName(name, addition), unitSom, quantity, subtotalSom }
      : { name: kitchenName(name, addition), unitSom: baseUnitSom, quantity, subtotalSom: baseUnitSom * quantity }) })),
    serviceFeeSom: (o.serviceFeeSom ?? 0) + o.shortages.reduce((s, x) => s + (x.status === 'KEPT' ? x.feeDeltaSom : 0), 0),
    /** "Bitta taom tugagan": what was asked and what the customer answered; null = never asked. */
    shortage: shortageView(o.shortages),
    canAskShortage: canAskShortage({ ...o, refundOpen: refund !== null && OPEN_REFUND.includes(refund.status) }),
    payment: o.payment ? {
      status: appPaymentStatus(o.payment.status), method: o.payment.method, isTest: o.payment.isTest,
      // The restaurant sees its own money: the way on the platform's card is DS's and the driver's.
      amountSom: som(o.payment.amountTiyin) - (o.fareOnCardSom ?? 0),
      cardLast4: o.payment.card?.last4 ?? null,
    } : o.isDemo
      // A demo order has no payment row; the app is shown a paid test payment so the card looks like a real paid order.
      ? { status: 'CONFIRMED_MANUAL', method: 'CARD', isTest: true, amountSom: o.totalSom, cardLast4: null }
      : null,
    /** Cash on delivery: the taxi driver pays the restaurant `amountSom` (the food total) at pickup and collects it from the customer.
     *  A pickup order (delivery.mode PICKUP): the customer pays it at the restaurant's counter. */
    cash: o.payment?.method === 'CASH' ? { amountSom: o.totalSom, acceptBy: iso(o.payment.expiresAt), accepted: o.payment.status !== CASH_PENDING } : null,
    /** What the restaurant checks before confirming real money. A Gmail signal is NEVER proof of a bank credit. */
    paymentEvidence: o.payment && o.payment.method !== 'CASH' ? {
      expectedAmountSom: som(o.payment.amountTiyin), status: appPaymentStatus(o.payment.status), isTest: o.payment.isTest,
      cardLast4: o.payment.card?.last4 ?? null, assignedAt: iso(o.payment.assignedAt), matchedAt: iso(o.payment.matchedAt),
      verifiedAt: iso(o.paymentVerifiedAt),
      signal: extras.incoming && {
        source: extras.incoming.source, amountSom: som(extras.incoming.amountTiyin), occurredAt: extras.incoming.occurredAt.toISOString(),
        receivedAt: extras.incoming.receivedAt.toISOString(), trustedSender: extras.incoming.trustedSender, cardLast4: extras.incoming.cardLast4,
        amountMatches: extras.incoming.amountTiyin === o.payment.amountTiyin,
      },
      notBankProof: !o.payment.isTest,
    } : null,
    // Progress of the latest dispatch, driven by the taxi operator bot: requested -> accepted -> dispatched -> delivered.
    // Only `stage: DELIVERED` (operator-confirmed, order COMPLETED) means delivery; nothing earlier does.
    taxi: taxi ? {
      status: taxi.status, stage: taxiStage(taxi.status), attemptNo: taxi.attemptNo,
      companyName: taxi.taxiCompany.name, acceptedAt: iso(taxi.acceptedAt),
      dispatchedAt: iso(taxi.dispatchedAt), deliveredAt: iso(taxi.deliveredAt),
    } : null,
    courier: c && c.status !== 'FALLBACK_TAXI' ? {
      status: c.status,
      name: cAssigned ? (c.courier?.name ?? null) : null,
      phone: cAssigned ? (c.courier?.phone ?? null) : null,
      assignedAt: iso(c.assignedAt),
      pickedUpAt: iso(c.pickedUpAt),
      deliveredAt: iso(c.deliveredAt),
      /** While he is on the way to the restaurant: when he comes. */
      arrival: c.status === 'ASSIGNED' ? extras.arrival ?? null : null,
      /** Not used since 2026-12-30 (the owner removed it); null hides the card in the installed restaurant app. */
      handoverCode: null,
    } : null,
    taxiCompanyName: o.taxiCompany?.name ?? null,
    /** Walking delivery. preference: what the customer allowed (TAXI | WALK_OK); mode: what happens (TAXI | SELF, fixed at "Tayyor").
     *  Only a WALK_OK order shares the customer's map point, so the restaurant can judge the distance and walk there.
     *  Pickup ("O‘zim olib ketaman"): preference and mode are both PICKUP from checkout; pickedUpAt = "Mijozga berildi". */
    delivery: {
      preference: o.deliveryPreference, mode: o.deliveryMode, selfDeliveredAt: iso(o.selfDeliveredAt), pickedUpAt: iso(o.pickedUpAt),
      location: o.deliveryPreference === 'WALK_OK' && o.deliveryLat !== null && o.deliveryLng !== null ? { lat: o.deliveryLat, lng: o.deliveryLng } : null,
    },
    customerName: o.customer.displayName ?? null,
    customerPhone: o.phoneSnapshot,
    addressText: o.addressText,
    isTest: o.paymentIsTest,
    rejectReason: o.rejectReason,
    restaurantDeadlineAt: iso(o.restaurantDeadlineAt),
    acceptedAt: iso(o.acceptedAt), paymentVerifiedAt: iso(o.paymentVerifiedAt),
    preparingStartedAt: iso(o.preparingStartedAt), readyAt: iso(o.readyAt),
    menuProblems: extras.menuProblems.map(p => ({ kind: p.kind, name: p.name })),
    refund: refund && {
      id: refund.id, kind: refund.kind, status: refund.status, reasonCode: refund.reasonCode, requestedBy: refund.requestedByType,
      paidAmountSom: som(refund.paidAmountTiyin), approvedAmountSom: refund.approvedAmountTiyin === null ? null : som(refund.approvedAmountTiyin),
      bankReference: refund.bankReference, hasReceipt: refund.receiptKey !== null, sentAt: iso(refund.sentAt), rejectReason: refund.rejectReason, requestedAt: refund.requestedAt.toISOString(),
    },
    attention: attentionCodes(o, extras),
    allowedActions: allowedActions({ ...o, paymentStatus: o.payment?.status ?? null, paymentMethod: o.payment?.method ?? null, paymentIsTest: o.paymentIsTest, refund: refund && { status: refund.status } }, extras, now),
    awaitingPaymentVerification: o.status === 'PAYMENT_MATCHED_UNVERIFIED',
  };
}
export type OrderView = ReturnType<typeof orderView>;

/** The detail view needs a few more reads (bank signal, current menu vs the order snapshot). */
async function loadArrival(row: Row): Promise<Arrival | null> {
  const c = row.courierDeliveries[0];
  if (c?.status !== 'ASSIGNED') return null;
  return courierArrival({
    courierId: c.courierId, transport: c.transport, assignedLat: c.assignedLat, assignedLng: c.assignedLng,
    last: c.courier && { lat: c.courier.lastLat, lng: c.courier.lastLng, at: c.courier.lastLocationAt },
    restaurant: { lat: row.restaurant.pickupLat, lng: row.restaurant.pickupLng },
  });
}

async function loadExtras(row: Row): Promise<Extras> {
  const extras: Extras = { ...NO_EXTRAS, arrival: await loadArrival(row) };
  if (row.payment?.matchedTransactionId) {
    const t = await db.incomingTransaction.findUnique({ where: { id: row.payment.matchedTransactionId } });
    if (t) extras.incoming = { source: t.source, amountTiyin: t.amountTiyin, occurredAt: t.occurredAt, receivedAt: t.receivedAt, trustedSender: t.trustedSender, cardLast4: t.cardLast4, minutePrecision: t.minutePrecision, status: t.status };
  }
  if (row.status === 'WAITING_RESTAURANT') {
    const ids = row.items.map(i => i.productId).filter((id): id is string => id !== null);
    const menu = new Map((await db.product.findMany({ where: { id: { in: ids } } })).map(p => [p.id, p]));
    const problems = validateSnapshot(row.items, menu, row.restaurantId);
    if (problems.length) extras.menuProblems = problems;
  }
  return extras;
}

/** Tenant isolation lives in the WHERE clause: another restaurant's order is just "not found". */
export async function getOrderView(restaurantId: string, orderId: string): Promise<OrderView | null> {
  const row = await db.order.findFirst({ where: { id: orderId, restaurantId }, select: detailSelect });
  return row ? orderView(row, await loadExtras(row)) : null;
}

export async function listOrders(restaurantId: string, q: z.output<typeof listQuerySchema>) {
  const base: Prisma.OrderWhereInput = {
    restaurantId,
    createdViaBot: true,
    ...(isProdRealMode() ? { NOT: { paymentIsTest: true, isDemo: false, deliveryMode: 'COURIER' } } : {}),
  };
  // AND, not a spread: the tab filter and the page cursor both use OR.
  const where: Prisma.OrderWhereInput = {
    AND: [base, filterWhere(q.filter), ...(q.cursor ? [beforeCursor('createdAt', q.cursor)] : [])],
  };
  const [rows, grouped, unchosen, attention, cashPending, manualPending] = await Promise.all([
    db.order.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.limit + 1, select: detailSelect }),
    db.order.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
    db.order.count({ where: { AND: [base, { status: 'PREPARING', prepChosenMinutes: null }] } }),
    db.order.count({ where: { AND: [base, ATTENTION_WHERE] } }),
    db.order.count({ where: { AND: [base, CASH_PENDING_WHERE] } }),
    db.order.count({ where: { AND: [base, MANUAL_CHECK_WHERE] } }),
  ]);
  const page = rows.slice(0, q.limit);
  const count = (s: readonly OrderStatus[]) => grouped.filter(g => s.includes(g.status)).reduce((n, g) => n + g._count._all, 0);
  const arrivals = await Promise.all(page.map(loadArrival));
  return {
    orders: page.map((r, i) => orderView(r, { ...NO_EXTRAS, arrival: arrivals[i] })),
    nextCursor: rows.length > q.limit ? encodeCursor(page[page.length - 1]!.createdAt, page[page.length - 1]!.id) : null,
    counts: {
      incoming: count(FILTERS.incoming), inProgress: count(FILTERS.inProgress), toCook: count(FILTERS.toCook), ready: count(FILTERS.ready), attention,
      new: count(FILTERS.incoming) + unchosen + cashPending + manualPending, cooking: count(['PREPARING']) - unchosen, waiting: count(WAITING_STATUSES) - cashPending - manualPending,
    },
  };
}

export type ActionOutcome =
  | { ok: true; order: OrderView; autoStart?: { started: boolean; reason?: string } }
  | { ok: false; httpStatus: 400 | 404 | 409; error: string; status?: string; problems?: SnapshotProblem[] };

const BAD_INPUT = new Set(['TAYYORLASH_VAQTI_NOTOGRI', 'RAD_SABABI_NOTOGRI', 'SABAB_NOTOGRI', 'CHEK_RASMI_NOTOGRI', 'YETKAZISH_USULI_NOTOGRI']);
const WRONG_STATE = new Set(['TOLOV_MOS_EMAS_YOKI_AVVAL_TASDIQLANGAN', 'TAYYORLASH_UCHUN_TOLOV_TASDIGI_KERAK',
  'BUYURTMA_TAYYORLASHDA_EMAS', 'QAYTARISH_JARAYONIDA', 'CHEK_RASMI_TAKROR', 'REFUND_SUMMASI_MOS_EMAS', 'NOTOGRI_OTISH', 'HOLAT_ORALIQDA_OZGARDI']);
/** The stored bank signal does not match the payment (amount, sender, link): the restaurant must not confirm. */
const EVIDENCE_INVALID = new Set(['TOLOV_SUMMASI_MOS_EMAS', 'TOLOV_MOS_EMAS']);

/**
 * After the payment the restaurant says "ready in N minutes" (counted from this moment). Cooking has already started by itself with the
 * default time, so this only corrects the promise: Order.prepMinutes (the clock the customer and the taxi scheduler read) becomes
 * N + the minutes already cooked, and the clean choice is kept in prepChosenMinutes/prepChosenAt and in the audit event for later analysis.
 * Compare-and-swap on the cooking start; a taxi dispatch that was not sent yet is moved, a sent one is never touched.
 */
export async function setPrepTime(restaurantId: string, orderId: string, chosen: number | undefined, now = new Date()): Promise<'OK' | 'STALE'> {
  // No time given (the apps no longer ask): the kitchen only acknowledges the order, the restaurant's hidden default is recorded as the promise.
  const minutes = chosen ?? Math.min(PREP_CHOICE_MAX, Math.max(PREP_CHOICE_MIN, (await db.restaurant.findUnique({ where: { id: restaurantId }, select: { defaultPrepMinutes: true } }))?.defaultPrepMinutes ?? 25));
  if (!Number.isInteger(minutes) || minutes < PREP_CHOICE_MIN || minutes > PREP_CHOICE_MAX) throw new Error('TAYYORLASH_VAQTI_NOTOGRI');
  return db.$transaction(async tx => {
    const o = await tx.order.findFirst({
      where: { id: orderId, restaurantId, createdViaBot: true, status: 'PREPARING', payment: { is: { status: { in: ['CONFIRMED_MANUAL', 'CASH_ACCEPTED'] } } } },
      select: { id: true, preparingStartedAt: true, prepMinutes: true },
    });
    if (!o?.preparingStartedAt) return 'STALE';
    const elapsed = Math.max(0, Math.round((now.getTime() - o.preparingStartedAt.getTime()) / 60_000));
    const total = Math.min(240, minutes + elapsed);
    const updated = await tx.order.updateMany({
      where: { id: o.id, status: 'PREPARING', restaurantId, preparingStartedAt: o.preparingStartedAt },
      data: { prepMinutes: total, prepChosenMinutes: minutes, prepChosenAt: now },
    });
    if (updated.count !== 1) return 'STALE';
    if (await shortageOpen(tx, o.id)) throw new Error('HOLAT_ORALIQDA_OZGARDI'); // the customer is still choosing: nothing to accept yet (rolls back)
    // The tap was made on a screen that did not show the added dishes yet (rolls back): the bell goes on and the app shows them with the next poll.
    if (await additionWaiting(tx, o.id, new Date(now.getTime() - ADDITION_SEEN_MS))) throw new Error('HOLAT_ORALIQDA_OZGARDI');
    await acknowledgeAdditions(tx, o.id, now);
    await tx.orderShortage.updateMany({ where: { orderId: o.id, status: 'KEPT', restaurantSeenAt: null }, data: { restaurantSeenAt: now } }); // "Qabul qildim" is said about the changed order
    await rescheduleTaxiForPrep(tx, o.id, o.preparingStartedAt, total);
    await tx.orderEvent.create({ data: {
      orderId: o.id, actorTelegramId: `restaurant-api:${restaurantId}`, actorType: 'RESTAURANT_STAFF', action: 'PREP_TIME_SET',
      fromStatus: 'PREPARING', toStatus: 'PREPARING',
      details: { minutes, elapsedMinutes: elapsed, totalMinutes: total, previousTotalMinutes: o.prepMinutes },
    } });
    return 'OK';
  });
}

export type ActionArgs = {
  prepMinutes?: number | undefined; chosenMinutes?: number | undefined; reason?: (typeof REJECT_REASONS)[number] | (typeof RESTAURANT_REASONS)[number] | undefined;
  note?: string | undefined; decision?: 'APPROVE' | 'REJECT' | undefined; rejectReason?: (typeof REFUND_REJECT_REASONS)[number] | undefined;
  receipt?: StoredReceipt | undefined; expectedStatus?: string | undefined; delivery?: 'TAXI' | 'SELF' | undefined;
};

/** Runs one restaurant action through the same services the Telegram staff buttons used. The restaurant id is the
 *  session's; nothing here writes Order.status directly. */
export async function performOrderAction(
  engine: PaymentEngineV3,
  restaurantId: string,
  orderId: string,
  action: OrderAction,
  args: ActionArgs,
  /** A DS administrator pressing this restaurant's button (admin-orders); the audit then says `admin:<id>`, every check is unchanged. */
  by?: { adminTelegramId: string },
): Promise<ActionOutcome> {
  const current = await db.order.findFirst({
    where: { id: orderId, restaurantId, createdViaBot: true },
    select: { status: true, isDemo: true, estimatedPrepMinutes: true, restaurant: { select: { defaultPrepMinutes: true } }, payment: { select: { method: true } } },
  });
  if (!current) return { ok: false, httpStatus: 404, error: 'NOT_FOUND' };
  if (current.isDemo) {
    // Admin "sinov" order: handled by its own tiny state machine, never by the payment / taxi / commission services.
    if (args.expectedStatus && args.expectedStatus !== current.status && !(action === 'MARK_READY' && current.status === 'READY')) return { ok: false, httpStatus: 409, error: 'STALE', status: current.status };
    const r = await applyDemoAction(restaurantId, orderId, action);
    if (r !== 'OK') {
      return { ok: false, httpStatus: 409, error: r === 'NOT_ALLOWED' ? 'INVALID_STATE' : 'STALE', status: (await db.order.findFirst({ where: { id: orderId, restaurantId }, select: { status: true } }))?.status };
    }
    const demoView = await getOrderView(restaurantId, orderId);
    return demoView ? { ok: true, order: demoView } : { ok: false, httpStatus: 404, error: 'NOT_FOUND' };
  }
  const cash = current.payment?.method === 'CASH';
  const manual = current.payment?.method === CARD_MANUAL;
  if (args.expectedStatus && args.expectedStatus !== current.status) {
    return { ok: false, httpStatus: 409, error: 'STALE', status: current.status };
  }
  const stale = async (error = 'STALE'): Promise<ActionOutcome> => ({
    ok: false, httpStatus: 409, error,
    status: (await db.order.findFirst({ where: { id: orderId, restaurantId }, select: { status: true } }))?.status,
  });
  const alreadyReady = async (a: OrderAction) => a === 'MARK_READY'
    && (await db.order.findFirst({ where: { id: orderId, restaurantId }, select: { status: true } }))?.status === 'READY';
  const staff = by ? { actorRestaurantId: restaurantId, actedByAdmin: by.adminTelegramId } : { actorRestaurantId: restaurantId };
  const actor = { ...staff, orderId };
  const label = by ? `admin:${by.adminTelegramId}` : `restaurant-api:${restaurantId}`;
  // One preparation time, asked once: the explicit value, else the one stored at acceptance, else the restaurant default.
  const prepMinutes = args.prepMinutes ?? current.estimatedPrepMinutes ?? current.restaurant.defaultPrepMinutes;
  let autoStart: { started: boolean; reason?: string } | undefined;
  try {
    if (action === 'ACCEPT' && cash) {
      // Cash on delivery: this tap is the restaurant's decision; cooking then starts by itself, as after a verified card payment.
      const r = await acceptCashOrder(actor);
      if (r.result === 'EXPIRED') return stale('TIMED_OUT');
      if (r.result === 'STALE') return stale();
      autoStart = await autoStartPreparing(staff, orderId);
      // The accept tap IS the kitchen's acknowledgement: no second "Qabul qildim" for a cash order (it also stops the bell).
      if (autoStart.started) await setPrepTime(restaurantId, orderId, undefined).catch(() => undefined);
    } else if (action === 'REJECT' && cash) {
      if ((await rejectCashOrder({ ...actor, reason: args.reason as (typeof REJECT_REASONS)[number] })).result !== 'DONE') return stale();
    } else if (action === 'VERIFY_PAYMENT' && manual) {
      // "Shirin" mode: this tap is the restaurant saying the money is on its card (it checked its own bank); cooking then starts by itself.
      const r = await confirmRestaurantCheckedPayment(actor);
      if (r.result === 'EXPIRED') return stale('TIMED_OUT');
      if (r.result === 'STALE') return stale();
      autoStart = await autoStartPreparing(staff, orderId);
      // The confirming tap IS the kitchen's acknowledgement, like accepting a cash order: no second "Qabul qildim" and the bell stops.
      if (autoStart.started) await setPrepTime(restaurantId, orderId, undefined).catch(() => undefined);
    } else if (action === 'REJECT' && manual) {
      if ((await rejectRestaurantCheckedOrder({ ...actor, reason: args.reason as (typeof REJECT_REASONS)[number] })).result !== 'DONE') return stale();
    } else if (action === 'CANCEL_ORDER' && cash) {
      const r = await cancelCashOrder({ restaurantId, actorLabel: label, orderId, reasonCode: args.reason as string, ...(args.note ? { note: args.note } : {}) });
      if (r.result === 'NOT_FOUND') return { ok: false, httpStatus: 404, error: 'NOT_FOUND' };
      if (r.result !== 'CANCELLED') return stale('INVALID_STATE');
    } else if (action === 'ACCEPT') {
      const r = await acceptOrder(engine, { ...actor, prepMinutes: args.prepMinutes ?? current.restaurant.defaultPrepMinutes });
      if (r.result === 'PROBLEMS') {
        return { ok: false, httpStatus: 409, error: 'ORDER_PROBLEMS', status: 'WAITING_RESTAURANT', problems: r.problems };
      }
      if (r.result === 'RESTAURANT_CLOSED') return stale('RESTAURANT_CLOSED');
      if (r.result === 'TIMED_OUT') return stale('TIMED_OUT');
      if (r.result === 'STALE') return stale();
    } else if (action === 'REJECT') {
      if ((await rejectOrder({ ...actor, reason: args.reason as (typeof REJECT_REASONS)[number] })).result === 'STALE') return stale();
    } else if (action === 'VERIFY_PAYMENT') {
      const r = await takeStaffAction({ ...actor, action: 'VERIFY_PAYMENT' });
      if (!r.changed) return stale();
      // Only after this explicit, audited verification may cooking start by itself.
      autoStart = await autoStartPreparing(staff, orderId);
    } else if (action === 'START_PREPARING' || action === 'MARK_READY') {
      // READY is idempotent: a double tap or a retry after a lost response must not turn into an error. Nothing is written twice.
      if (action === 'MARK_READY' && current.status === 'READY') {
        const view = await getOrderView(restaurantId, orderId);
        return view ? { ok: true, order: view } : { ok: false, httpStatus: 404, error: 'NOT_FOUND' };
      }
      try {
        const r = await takeStaffAction({ ...actor, action, ...(action === 'START_PREPARING' ? { prepMinutes } : {}), ...(action === 'MARK_READY' && args.delivery ? { delivery: args.delivery } : {}) });
        if (!r.changed && !(await alreadyReady(action))) return stale();
      } catch (err) {
        // Concurrent taps: the loser's transition is refused because the winner already made the order READY - that is success.
        if (!(await alreadyReady(action))) throw err;
      }
    } else if (action === 'SELF_DELIVERED') {
      const r = await completeSelfDelivery({ restaurantId, orderId, actorLabel: label });
      if (r === 'NOT_FOUND') return { ok: false, httpStatus: 404, error: 'NOT_FOUND' };
      if (r === 'STALE') return stale('INVALID_STATE');
    } else if (action === 'PICKED_UP') {
      const r = await completePickup({ restaurantId, orderId, actorLabel: label });
      if (r === 'NOT_FOUND') return { ok: false, httpStatus: 404, error: 'NOT_FOUND' };
      if (r === 'STALE') return stale('INVALID_STATE');
    } else if (action === 'REFUND_SENT') {
      // Owner decision 2026-11-22: the administrator sends every refund. An older app may still offer the button: it is refused, nothing changes.
      return stale('REFUND_BY_PLATFORM');
    } else if (action === 'SET_PREP_TIME') {
      if (await setPrepTime(restaurantId, orderId, args.chosenMinutes) === 'STALE') return stale('INVALID_STATE');
    } else if (action === 'CANCEL_ORDER') {
      const r = await requestCancellation({ actorType: 'RESTAURANT_STAFF', actorTelegramId: label, restaurantId, orderId,
        reasonCode: args.reason as string, ...(args.note ? { note: args.note } : {}) });
      if (r.result === 'NOT_FOUND') return { ok: false, httpStatus: 404, error: 'NOT_FOUND' };
      if (r.result === 'ALREADY_REQUESTED') return stale('REFUND_ALREADY_OPEN');
      if (r.result !== 'APPROVED') return stale('INVALID_STATE');
    } else {
      // refund steps address the order's latest open refund
      const open = await db.refundRequest.findFirst({
        where: { orderId, status: 'REQUESTED', order: { restaurantId } },
        orderBy: { number: 'desc' }, select: { id: true },
      });
      if (!open) return stale('NO_OPEN_REFUND');
      const r = await decideRefund({ actorTelegramId: label, restaurantId, refundId: open.id, decision: action === 'REFUND_APPROVE' ? 'APPROVE' : 'REJECT',
        ...(action === 'REFUND_REJECT' ? { rejectReason: args.rejectReason! } : {}) });
      if (r.result === 'NOT_FOUND') return { ok: false, httpStatus: 404, error: 'NOT_FOUND' };
      if (r.result === 'STALE') return stale();
    }
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'RUXSAT_YOQ') return { ok: false, httpStatus: 404, error: 'NOT_FOUND' };
    if (code === 'POOL_ADMIN_QAYTARADI') return stale('REFUND_BY_PLATFORM'); // the platform holds this money: the administrator sends the refund
    if (BAD_INPUT.has(code)) return { ok: false, httpStatus: 400, error: code };
    if (action === 'VERIFY_PAYMENT' && EVIDENCE_INVALID.has(code)) return stale('PAYMENT_EVIDENCE_INVALID');
    if (WRONG_STATE.has(code) || EVIDENCE_INVALID.has(code)) return stale('INVALID_STATE');
    throw err;
  }
  const order = await getOrderView(restaurantId, orderId);
  return order ? { ok: true, order, ...(autoStart ? { autoStart } : {}) } : { ok: false, httpStatus: 404, error: 'NOT_FOUND' };
}
