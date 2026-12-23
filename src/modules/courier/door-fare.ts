/**
 * Who is paid for the way, and how. `Order.taxiFareSom` is the km tariff's price of the way (NULL = no such price).
 *  - `Order.fareOnCardSom` set (owner 2026-12-23, evening): the customer paid that much of it by card, together with the food, onto the platform's
 *    card; DS pays the driver. Frozen with the payment: when the address changes and the way costs more, only the difference is paid at the door.
 *  - NULL: the customer hands the price to the driver at the door (cash, a restaurant with its own cards, older apps).
 *  - neither: a DS courier's zone price goes on the card together with the food, as before the tariff.
 */
export interface FareOrder { deliveryMode?: string; courierFeeSom?: number | null; taxiFareSom?: number | null; fareOnCardSom?: number | null }
/** Not optional on purpose: a query that forgot the column must not compile, it would send the driver to collect money that was already paid. */
export interface PaidFare { taxiFareSom: number | null; fareOnCardSom: number | null; payment: { method: string } | null }

/** The part of a card transfer that is the delivery price: a card payment is always totalSom + this. */
export const feeOnCardSom = (o: FareOrder): number => o.fareOnCardSom ?? (o.deliveryMode === 'COURIER' && o.taxiFareSom == null ? o.courierFeeSom ?? 0 : 0);

/** What the customer still hands over at the door for a way that costs `waySom` now. */
export function doorSom(o: PaidFare, waySom: number): number {
  if (o.payment?.method === 'CASH') return waySom;
  return o.fareOnCardSom == null ? waySom : Math.max(0, waySom - o.fareOnCardSom);
}

/** DS, not the customer, pays the driver: the way is on the card, or a paid DS courier order went to a taxi. `fromCourier` = it was a DS courier's before. */
export const dsPaysDriver = (o: PaidFare, fromCourier: boolean): boolean => o.payment?.method !== 'CASH' && (o.fareOnCardSom != null || (fromCourier && o.taxiFareSom == null));
