import type { OrderView } from './types';

/**
 * Which one screen an order shows now. One place decides it, from what the server reported and nothing else: "at the door" needs somebody who
 * pressed the button, "delivered" needs the reported delivery, a refund counts as sent only when it was sent.
 */
export type OrderFace =
  | 'DISH_GONE'
  | 'PAY' | 'PAY_QUEUED' | 'PAY_NO_CARD' | 'PAY_OVER' | 'CASH_WAIT' | 'CHECKING'
  | 'RESTAURANT_WAIT' | 'COOKING' | 'READY' | 'ROAD' | 'WALKING' | 'SEARCHING' | 'PICKUP_READY'
  | 'DOOR' | 'ASK_RECEIVED' | 'NOT_RECEIVED' | 'DONE'
  | 'REFUND_ASKED' | 'REFUND_SENT' | 'CANCELLED' | 'EXPIRED';

export type FaceInput = Pick<OrderView, 'stage' | 'payment' | 'awaitingRestaurant' | 'receivedAt' | 'notReceivedAt' | 'canConfirmReceived' | 'canReportNotReceived' | 'refund' | 'shortage'>;

export function orderFace(o: FaceInput, payLeft: number | null): OrderFace {
  // A dish ran out: nothing goes on until the customer has answered, or paid the difference of the dearer dishes.
  if (o.shortage?.state === 'ASKED') return 'DISH_GONE';
  if (o.shortage?.state === 'PAYING') return payFace(o.payment, payLeft);
  const refundSent = o.refund?.status === 'SENT' || o.refund?.status === 'CONFIRMED';
  switch (o.stage) {
    case 'CANCELLED': return refundSent ? 'REFUND_SENT' : 'CANCELLED';
    case 'EXPIRED': return refundSent ? 'REFUND_SENT' : 'EXPIRED';
    case 'CANCELLATION_REQUESTED': return 'REFUND_ASKED';
    case 'PAYMENT_PENDING': return o.payment?.method === 'CASH' ? 'CASH_WAIT' : payFace(o.payment, payLeft);
    case 'PAYMENT_CHECKING': return 'CHECKING';
    case 'PREPARING': return o.awaitingRestaurant ? 'RESTAURANT_WAIT' : 'COOKING';
    case 'READY': case 'TAXI_REQUESTED': case 'TAXI_ACCEPTED': case 'COURIER_SEARCHING': case 'COURIER_ASSIGNED': return 'READY';
    case 'PICKUP_READY': return 'PICKUP_READY';
    case 'NEEDS_HELP': return 'SEARCHING';
    case 'SELF_DELIVERY': return o.receivedAt ? 'DONE' : 'WALKING';
    case 'TAXI_SENT': case 'COURIER_ON_WAY': return o.receivedAt ? 'DONE' : o.canConfirmReceived ? 'DOOR' : 'ROAD';
    case 'DELIVERED':
      if (o.receivedAt) return 'DONE';
      if (o.notReceivedAt) return 'NOT_RECEIVED';
      return o.canConfirmReceived && o.canReportNotReceived ? 'ASK_RECEIVED' : 'DONE'; // after a few hours nobody is asked any more
  }
}

function payFace(pay: FaceInput['payment'], payLeft: number | null): OrderFace {
  if (payLeft !== null && payLeft <= 0) return 'PAY_OVER'; // the server closes it a moment later: from now on nobody must be told to pay
  if (!pay || pay.queued) return 'PAY_QUEUED';
  if (pay.mode === 'MOCK') return 'PAY';
  if (!pay.instructions) return 'PAY_QUEUED';
  return pay.instructions.recipientUnavailable || !pay.instructions.cardNumber ? 'PAY_NO_CARD' : 'PAY';
}

export type FlowStepKey = 'PAY' | 'COOK' | 'ROAD' | 'HOME';
/** The row of round marks: how far the order is. Shown only while it moves forward. */
export function flowSteps(face: OrderFace, pickup: boolean): Array<{ key: FlowStepKey; state: 'done' | 'current' | 'todo' }> | null {
  const at = face === 'CASH_WAIT' || face === 'CHECKING' ? 0 : face === 'RESTAURANT_WAIT' || face === 'COOKING' ? 1 : face === 'READY' || face === 'ROAD' || face === 'WALKING' ? 2 : null;
  if (at === null) return null;
  const keys: FlowStepKey[] = pickup ? ['PAY', 'COOK', 'HOME'] : ['PAY', 'COOK', 'ROAD', 'HOME'];
  return keys.map((key, i) => ({ key, state: i < at ? 'done' : i === at ? 'current' : 'todo' }));
}
