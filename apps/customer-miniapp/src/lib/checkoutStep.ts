/**
 * What the one button at the bottom of the checkout does now. The order can be placed only on 'go': the way to get the food, the way to pay,
 * the phone and (unless the customer collects the food) the address are all given by the customer; nothing is assumed (owner 2026-12-22).
 */
export type CheckoutStep = 'busy' | 'way' | 'addr' | 'pay' | 'phone' | 'go';

export interface CheckoutStepInput {
  busy: boolean;
  /** A way to get the food is chosen and still offered. */
  way: boolean;
  pickup: boolean;
  address: boolean;
  pay: boolean;
  phone: boolean;
}

export function checkoutStep(x: CheckoutStepInput): CheckoutStep {
  if (x.busy) return 'busy';
  if (!x.way) return 'way';
  if (!x.pickup && !x.address) return 'addr';
  if (!x.pay) return 'pay';
  return x.phone ? 'go' : 'phone';
}

/** Steps where the button only shows what is missing on this very page (and marks it red when tapped). */
export const isWaiting = (s: CheckoutStep): boolean => s === 'way' || s === 'pay';
