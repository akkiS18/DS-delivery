import { db } from '../../lib/db.js';
import { escapeHtml } from '../legal/pages.js';

/** Final only: CANCELLATION_REQUESTED may still be refused, and then the order goes on with the same courier. */
const CANCELLED_FOR_GOOD = ['CANCELLED', 'CUSTOMER_CANCELLED', 'RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED', 'PAYMENT_EXPIRED', 'FAILED'] as const;
const OPEN = ['OFFERED', 'ASSIGNED', 'PICKED_UP'];

/**
 * An order cancelled after a courier was called leaves his screen: every step on it is refused (ORDER_CANCELLED), so without this he keeps it
 * for ever and gets no other order. Runs in the worker cycle, because an order is cancelled in many places. The courier stays on the row:
 * his app finds it in the history as cancelled and tells him. No money is written; when the food is already with him an admin decides.
 * Returns the messages for the admins.
 */
export async function closeCancelledDeliveries(now: Date, onlyOrderId?: string): Promise<string[]> {
  const rows = await db.courierDelivery.findMany({
    where: { status: { in: OPEN }, order: { status: { in: [...CANCELLED_FOR_GOOD] } }, ...(onlyOrderId ? { orderId: onlyOrderId } : {}) },
    select: { id: true, orderId: true },
    take: 50,
  });
  const alerts: string[] = [];
  for (const row of rows) {
    const alert = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${row.orderId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "CourierDelivery" WHERE "id" = ${row.id} FOR UPDATE`;
      const d = await tx.courierDelivery.findUniqueOrThrow({
        where: { id: row.id },
        include: { courier: { select: { name: true, phone: true } }, order: { select: { code: true, status: true } } },
      });
      if (!OPEN.includes(d.status) || !CANCELLED_FOR_GOOD.some(s => s === d.order.status)) return null;
      await tx.courierOffer.updateMany({ where: { deliveryId: d.id, status: 'PENDING' }, data: { status: 'CANCELLED', respondedAt: now } });
      await tx.courierDelivery.update({ where: { id: d.id }, data: { status: 'CANCELLED' } });
      await tx.orderEvent.create({
        data: {
          orderId: d.orderId, actorTelegramId: 'SYSTEM', actorType: 'SYSTEM', action: 'COURIER_DELIVERY_CANCELLED',
          fromStatus: d.order.status, toStatus: d.order.status, details: { deliveryId: d.id, courierId: d.courierId, was: d.status },
        },
      });
      if (d.status !== 'PICKED_UP' || !d.courier) return null;
      return `⚠️ #${escapeHtml(d.order.code)} bekor bo‘ldi, lekin taom kuryer ${escapeHtml(d.courier.name)} (${escapeHtml(d.courier.phone)}) qo‘lida. ` +
        'Unga qo‘ng‘iroq qiling: taomni nima qilishini ayting. Yo‘l haqi yozilmadi, uni o‘zingiz hal qiling.';
    });
    if (alert) alerts.push(alert);
  }
  return alerts;
}
