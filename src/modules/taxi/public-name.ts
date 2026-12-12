/**
 * What a CUSTOMER sees instead of the taxi company's name (owner 2026-12-12): always "Kuryer", whichever company brings the order. The restaurant,
 * the operator and the administrator keep seeing the real name. Every customer answer goes through here, so installed apps show it too.
 */
export const PUBLIC_CARRIER_NAME = 'Kuryer';

/** Names for a list the customer picks from: "Kuryer", or "Kuryer 1", "Kuryer 2" when there is more than one to tell apart. */
export const publicCarrierName = (index: number, count: number): string => (count > 1 ? `${PUBLIC_CARRIER_NAME} ${index + 1}` : PUBLIC_CARRIER_NAME);
