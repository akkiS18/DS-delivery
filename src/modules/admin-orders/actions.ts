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
 *  - taxi reassign / retry: the existing taxi problem screen handles it (while TAXI_SENT / TAXI_DELIVERED can still be pressed here).
 */
export const ADMIN_ORDER_ACTIONS = [
  'ACCEPT', 'REJECT', 'VERIFY_PAYMENT', 'START_PREPARING', 'MARK_READY', 'SELF_DELIVERED', 'PICKED_UP',
  'TAXI_ACCEPT', 'TAXI_SENT', 'TAXI_DELIVERED',
  'COURIER_PICKED_UP', 'COURIER_DELIVERED',
  'ASSIGN_COURIER', 'SWITCH_TO_TAXI',
  'BACK_TO_PREPARING', 'REOPEN_ORDER',
  'SHORTAGE_KEEP', 'SHORTAGE_CANCEL', 'SHORTAGE_PAID',
] as const;
export type AdminOrderAction = (typeof ADMIN_ORDER_ACTIONS)[number];

/** Why the administrator pressed it: required, kept in the audit. */
export const ADMIN_ACTION_REASONS = ['APP_DOWN', 'PHONE_CONFIRMED', 'TAXI_SAID', 'CUSTOMER_SAID', 'OTHER'] as const;
export type AdminActionReason = (typeof ADMIN_ACTION_REASONS)[number];

const RESTAURANT_SIDE: ReadonlySet<OrderAction> = new Set(['ACCEPT', 'REJECT', 'VERIFY_PAYMENT', 'START_PREPARING', 'MARK_READY', 'SELF_DELIVERED', 'PICKED_UP']);
const STUCK_TAXI: ReadonlySet<string> = new Set(['DECLINED', 'NEEDS_HELP', 'CANCELLATION_PENDING']);
const OPEN_REFUND = ['REQUESTED', 'APPROVED', 'SENT', 'DISPUTED'];

export interface AdminActionInput {
  status: string;
  createdViaBot: boolean;
  isDemo: boolean;
  paymentIsTest: boolean;
  restaurantDeadlineAt: Date | null;
  deliveryMode: string;
  deliveryPreference?: string | null | undefined;
  payment: { method: string; status: string } | null;
  /** Latest refund request, if any. */
  refund: { status: string } | null;
  /** Latest taxi dispatch (highest attempt), if any. */
  taxi: { status: string } | null;
  /** "A dish ran out" questions of the order. */
  shortages?: Array<{ status: string }> | undefined;
  /** Latest courier delivery, if any. */
  courier?: { status: string; courierId: string | null } | null | undefined;
}

export function adminActionsFor(o: AdminActionInput, now = new Date()): AdminOrderAction[] {
  if (!o.createdViaBot || o.isDemo) return [];
  const refundOpen = o.refund !== null && OPEN_REFUND.includes(o.refund.status);
  if (o.status === 'COMPLETED') return !refundOpen ? ['REOPEN_ORDER'] : [];

  // The customer was asked about a dish that ran out: the administrator calls and presses the answer for them. Nothing else may move meanwhile.
  if (o.shortages?.some(s => s.status === 'ASKED')) return ['SHORTAGE_KEEP', 'SHORTAGE_CANCEL'];
  if (o.shortages?.some(s => s.status === 'PAYING')) return ['SHORTAGE_PAID'];

  const manual = o.payment?.method === CARD_MANUAL;
  const restaurant = allowedActions({
    status: o.status as never, createdViaBot: o.createdViaBot, restaurantDeadlineAt: o.restaurantDeadlineAt, isDemo: o.isDemo,
    paymentStatus: o.payment?.status ?? null, paymentMethod: o.payment?.method ?? null, refund: o.refund, paymentIsTest: o.paymentIsTest,
    deliveryMode: o.deliveryMode,
  }, undefined, now)
    .filter(a => RESTAURANT_SIDE.has(a))
    .filter(a => !(manual && (a === 'VERIFY_PAYMENT' || a === 'REJECT'))) as AdminOrderAction[];
  const out: AdminOrderAction[] = [...restaurant];

  const paid = isPaymentCleared(o.payment?.status ?? null);
  const cooking = o.status === 'PREPARING' || o.status === 'READY';
  const notPickup = o.deliveryMode !== 'PICKUP' && o.deliveryPreference !== 'PICKUP';

  if (o.deliveryMode === 'TAXI' && o.taxi) {
    const t = o.taxi.status;
    const stuck = STUCK_TAXI.has(t);
    if (t === 'REQUESTED' && cooking) out.push('TAXI_ACCEPT');
    if ((t === 'ACCEPTED' || stuck) && cooking) out.push('TAXI_SENT');
    if ((t === 'ASSIGNED' || stuck) && o.status === 'READY' && paid && !refundOpen) {
      out.push('TAXI_DELIVERED');
    }
  }

  if (o.deliveryMode === 'COURIER' && o.courier && o.courier.courierId !== null) {
    const cs = o.courier.status;
    if (cs === 'ASSIGNED' && cooking && paid && !refundOpen) out.push('COURIER_PICKED_UP');
    if ((cs === 'ASSIGNED' || cs === 'PICKED_UP') && o.status === 'READY' && paid && !refundOpen) out.push('COURIER_DELIVERED');
  }

  if (o.status === 'READY' && paid && !refundOpen && o.courier?.status !== 'PICKED_UP') {
    out.push('BACK_TO_PREPARING');
  }

  if (cooking && paid && !refundOpen && notPickup) {
    out.push('ASSIGN_COURIER', 'SWITCH_TO_TAXI');
  }

  return out;
}
