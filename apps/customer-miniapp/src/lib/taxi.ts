import type { TaxiOption } from './types';

/** The service the customer picked, while it is still offered. Nothing is ever pre-selected, not even a single service (owner 2026-12-12). */
export const keepTaxi = (options: TaxiOption[], current: string | null): string | null =>
  current !== null && options.some(o => o.id === current) ? current : null;

/**
 * Has the customer said how the food gets to them? The order cannot be placed before that: a pre-selected courier was ordered by people
 * standing 150 m from the restaurant. Walking and pickup are whole answers; otherwise the tile on offer (DS courier or a service) must be tapped.
 * `carriers` = courier tiles are shown at all: a courier picked for a far address is no answer once the customer moves the pin next door.
 */
export function deliveryChosen(x: { pickup: boolean; walk: boolean; carriers: boolean; courierOffered: boolean; courierPicked: boolean; taxiId: string | null }): boolean {
  return x.pickup || x.walk || (x.carriers && (x.courierOffered ? x.courierPicked : x.taxiId !== null));
}
