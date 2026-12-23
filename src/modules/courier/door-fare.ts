/**
 * Who is paid for the way, and how. With the km tariff the customer always hands the price of the way to the driver or courier at the door
 * (owner 2026-12-23): `Order.taxiFareSom` is that price, frozen at checkout. NULL = no such price: a DS courier's zone price then goes on the
 * card together with the food, as before.
 */
export interface FareOrder { deliveryMode?: string; courierFeeSom?: number | null; taxiFareSom?: number | null }

/** The part of a card transfer that is the delivery price: a card payment is always totalSom + this. */
export const feeOnCardSom = (o: FareOrder): number => (o.deliveryMode === 'COURIER' && o.taxiFareSom == null ? o.courierFeeSom ?? 0 : 0);

/** The order went from a DS courier to a taxi and the customer's card has already paid for the way: DS pays the driver, the customer does not. */
export const dsPaysDriver = (o: { taxiFareSom: number | null; payment: { method: string } | null }): boolean => o.payment?.method !== 'CASH' && o.taxiFareSom === null;
