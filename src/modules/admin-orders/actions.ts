import { CARD_MANUAL, isPaymentCleared } from '../payment/status.js';
import { allowedActions, type OrderAction } from '../restaurant-orders/service.js';

/**
 * DS Admin "Boshqarish" (owner decision 2026-12-16): when a restaurant's or a taxi company's app is down, the administrator presses
 * their button for them. Pure: which buttons to show. The server re-checks every transition through the same services the apps use.
 *
 * Left out on purpose:
 *  - "Shirin" mode (CARD_MANUAL) confirm / reject: only the restaurant can see its own bank balance;
 *  - cancelling after acceptance and refund steps: they have their own money flow (admin refunds);
 *  - DS courier deliveries: the courier's cash ledger is settled by the courier app (later stage);
 *  - taxi "no driver" / fallback: the existing taxi problem screen handles it.
 */
export const ADMIN_ORDER_ACTIONS = [
  'ACCEPT', 'REJECT', 'VERIFY_PAYMENT', 'START_PREPARING', 'MARK_READY', 'SELF_DELIVERED', 'PICKED_UP',
  'TAXI_ACCEPT', 'TAXI_SENT', 'TAXI_DELIVERED',
] as const;
export type AdminOrderAction = (typeof ADMIN_ORDER_ACTIONS)[number];

/** Why the administrator pressed it: required, kept in the audit. */
export const ADMIN_ACTION_REASONS = ['APP_DOWN', 'PHONE_CONFIRMED', 'TAXI_SAID', 'CUSTOMER_SAID', 'OTHER'] as const;
export type AdminActionReason = (typeof ADMIN_ACTION_REASONS)[number];

const RESTAURANT_SIDE: ReadonlySet<OrderAction> = new Set(['ACCEPT', 'REJECT', 'VERIFY_PAYMENT', 'START_PREPARING', 'MARK_READY', 'SELF_DELIVERED', 'PICKED_UP']);
const OPEN_REFUND = ['REQUESTED', 'APPROVED', 'SENT', 'DISPUTED'];

export interface AdminActionInput {
  status: string;
  createdViaBot: boolean;
  isDemo: boolean;
  paymentIsTest: boolean;
  restaurantDeadlineAt: Date | null;
  deliveryMode: string;
  payment: { method: string; status: string } | null;
  /** Latest refund request, if any. */
  refund: { status: string } | null;
  /** Latest taxi dispatch (highest attempt), if any. */
  taxi: { status: string } | null;
}

export function adminActionsFor(o: AdminActionInput, now = new Date()): AdminOrderAction[] {
  if (!o.createdViaBot || o.isDemo) return [];
  const manual = o.payment?.method === CARD_MANUAL;
  const restaurant = allowedActions({
    status: o.status as never, createdViaBot: o.createdViaBot, restaurantDeadlineAt: o.restaurantDeadlineAt, isDemo: o.isDemo,
    paymentStatus: o.payment?.status ?? null, paymentMethod: o.payment?.method ?? null, refund: o.refund, paymentIsTest: o.paymentIsTest,
    deliveryMode: o.deliveryMode,
  }, undefined, now)
    .filter(a => RESTAURANT_SIDE.has(a))
    .filter(a => !(manual && (a === 'VERIFY_PAYMENT' || a === 'REJECT'))) as AdminOrderAction[];
  const out: AdminOrderAction[] = [...restaurant];
  const t = o.taxi?.status;
  const cooking = o.status === 'PREPARING' || o.status === 'READY';
  if (t === 'REQUESTED' && cooking) out.push('TAXI_ACCEPT');
  if ((t === 'ACCEPTED' || t === 'NEEDS_HELP' || t === 'CANCELLATION_PENDING') && cooking) out.push('TAXI_SENT');
  const refundOpen = o.refund !== null && OPEN_REFUND.includes(o.refund.status);
  if (t === 'ASSIGNED' && o.status === 'READY' && isPaymentCleared(o.payment?.status ?? null) && !refundOpen) out.push('TAXI_DELIVERED');
  return out;
}
