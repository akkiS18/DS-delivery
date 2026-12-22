import { t } from '../i18n';
import type { PaymentMethod, PaymentOptions } from './types';

/** Which choices the checkout shows. Without server advice (older backend, quote failed) only the card is offered: the safe, existing behaviour. */
export interface MethodChoices { card: boolean; cash: boolean; cardBusy: boolean; cashNote: string | null }

export function methodChoices(options: PaymentOptions | null | undefined): MethodChoices {
  if (!options) return { card: true, cash: false, cardBusy: false, cashNote: null };
  const cash = options.cash.available;
  const cardOpen = options.card.state !== 'NONE';
  return {
    // A restaurant with no usable card can only take cash; if cash is off too, keep the card so the server answers with the real reason.
    card: cardOpen || !cash,
    cash,
    cardBusy: options.card.state === 'BUSY',
    cashNote: !cash && options.cash.reason === 'TOO_LARGE' ? t('Naqd to‘lov bu summa uchun mavjud emas.') : null,
  };
}

/**
 * The way to pay that is really chosen, or null. Nothing is ever pre-selected (owner 2026-12-22): the order cannot be sent before the customer
 * tapped one, not even when only one way is offered. A choice that is no longer offered is no answer either: the customer picks again.
 */
export function chosenMethod(chosen: PaymentMethod | null, options: PaymentOptions | null | undefined): PaymentMethod | null {
  const c = methodChoices(options);
  return (chosen === 'CASH' && c.cash) || (chosen === 'CARD' && c.card) ? chosen : null;
}
