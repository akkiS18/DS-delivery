/** Pure order close-reason formatter (zero DB imports) shared between admin-today and admin-reports. */

/** Reasons as the restaurant/customer apps send them; anything unknown is shown as is. */
export const CLOSE_REASON_LABELS: Record<string, string> = {
  UNAVAILABLE: 'mahsulot tugagan',
  PRICE_CHANGED: 'narx özgargan',
  CLOSED: 'restoran yopiq',
  OTHER: 'boşqa sabab',
  RESTAURANT_OUT_OF_STOCK: 'restoran: mahsulot tugagan',
  RESTAURANT_CANNOT_FULFIL: 'restoran: bajara olmaydi',
  RESTAURANT_CLOSED: 'restoran yopiq',
  RESTAURANT_OTHER: 'restoran: boşqa sabab',
  CUSTOMER_UNPAID: 'mijoz özi, tölamasdan',
  REFUND_APPROVED: 'mijoz sörovi, pul qaytariladi',
};

export const reasonText = (r: string | null | undefined): string => (r ? ` (${CLOSE_REASON_LABELS[r] ?? r})` : '');

/** One line for the card of a closed order. */
export function closeReasonOf(o: { status: string; rejectReason: string | null; cancelReason: string | null }): string | null {
  const why = (r: string | null) => (r ? `: ${CLOSE_REASON_LABELS[r] ?? r}` : '');
  switch (o.status) {
    case 'RESTAURANT_REJECTED': return `Restoran rad etdi${why(o.rejectReason)}`;
    case 'RESTAURANT_EXPIRED': return 'Restoran vaqtida javob bermadi';
    case 'PAYMENT_EXPIRED': return 'Tölov vaqtida kelmadi';
    case 'CUSTOMER_CANCELLED': return `Mijoz bekor qildi${why(o.cancelReason)}`;
    case 'CANCELLED': return `Bekor qilindi${why(o.cancelReason)}`;
    case 'FAILED': return 'Buyurtma bajarilmadi';
    default: return null;
  }
}
