/**
 * Older customer apps (Play 2.2.0 and before the km tariff) know only the taxi: they send no delivery choice and no price of the way, so their
 * orders never reached a DS courier (2026-12-25, order CKKDY). While a DS courier is on duty the checkout gives such an order to him
 * (orders/service.ts) and leaves this event on it. Those apps have no courier stages at all and break on an unknown one, so the
 * customer's view of a marked order keeps speaking the taxi's words. No imports on purpose: both the checkout and the views use it.
 */
export const COURIER_FOR_OLD_APP = 'COURIER_FOR_OLD_APP';

const TAXI_WORDS = { COURIER_SEARCHING: 'TAXI_REQUESTED', COURIER_ASSIGNED: 'TAXI_ACCEPTED', COURIER_ON_WAY: 'TAXI_SENT' } as const;
type CourierWord = keyof typeof TAXI_WORDS;

/** The stage an old app understands; every stage that is not a courier's own stays as it is. */
export const oldAppStage = <S extends string>(stage: S): Exclude<S, CourierWord> | (typeof TAXI_WORDS)[CourierWord] =>
  (stage in TAXI_WORDS ? TAXI_WORDS[stage as unknown as CourierWord] : stage) as Exclude<S, CourierWord> | (typeof TAXI_WORDS)[CourierWord];
