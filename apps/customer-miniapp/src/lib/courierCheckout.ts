import type { CourierQuote } from './types';

export interface CourierCheckoutInput {
  courierQuote: CourierQuote | null;
  pickup: boolean;
  walk: boolean;
  /** The customer tapped the DS Kuryer tile: its fee is added only then. */
  courierPicked: boolean;
  foodTotalSom: number;
  hasTaxiOptions: boolean;
  /** The way's price by kilometres, paid at the door; null = not known, or no such tariff (then a DS courier's zone price goes on the card as before). */
  fareSom?: number | null;
  /** A courier (DS or a taxi service) is the chosen way. */
  carrier?: boolean;
}

export interface CourierCheckoutState {
  courierMode: boolean;
  courierPrice: number | null;
  courierClosed: boolean;
  courierNeedsPoint: boolean;
  useCourier: boolean;
  hideTaxi: boolean;
  grandTotalSom: number;
  deliveryBlocked: boolean;
}

/** Pure derivation of DS Kuryer checkout state from the latest `/quote` response and current delivery toggles. */
export function courierCheckoutState(input: CourierCheckoutInput): CourierCheckoutState {
  const q = input.courierQuote;
  const courierMode = Boolean(q?.modeEnabled);
  const courierPrice = q && q.modeEnabled && q.available ? q.priceSom : null;
  const courierClosed = Boolean(q && q.modeEnabled && !q.available && q.reason === 'NO_COURIER');
  const courierNeedsPoint = Boolean(q && q.modeEnabled && !q.available && q.reason === 'NO_POINT');
  const useCourier = courierPrice !== null && input.courierPicked && !input.pickup && !input.walk;
  // Hide taxi picker whenever DS Kuryer is priced (Decision 25) or when courier mode has no online couriers and taxiBackup is off.
  const hideTaxi = courierPrice !== null || courierClosed;
  const grandTotalSom = input.foodTotalSom + (input.fareSom != null ? (input.carrier || useCourier ? input.fareSom : 0) : useCourier && courierPrice !== null ? courierPrice : 0);
  // Prevent submit if courier mode closed delivery (`NO_COURIER`) or needs a map point and user hasn't switched to PICKUP/WALK_OK.
  const deliveryBlocked = !input.pickup && !input.walk && courierMode && courierPrice === null && (courierClosed || (courierNeedsPoint && !input.hasTaxiOptions));
  return { courierMode, courierPrice, courierClosed, courierNeedsPoint, useCourier, hideTaxi, grandTotalSom, deliveryBlocked };
}
