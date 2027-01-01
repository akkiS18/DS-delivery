import { db } from '../../lib/db.js';
import { notifyAdmins } from '../admin-platform/service.js';
import { escapeHtml } from '../legal/pages.js';

/**
 * "Yordam" in DS Kuryer (docs/PLAN_KURYER_YANGI_KORINISH.md): the courier picks what went wrong and the administrators hear it at once.
 * Only a message and a line in the order's history: no status changes here, the administrator decides what happens to the order.
 */
export const COURIER_HELP_REASONS = ['RESTAURANT_PROBLEM', 'FOOD_LATE', 'BREAKDOWN'] as const;
export type CourierHelpReason = (typeof COURIER_HELP_REASONS)[number];
const LABEL: Record<CourierHelpReason, string> = {
  RESTAURANT_PROBLEM: 'Restoran yopiq yoki taom yo‘q',
  FOOD_LATE: 'Taom juda kechikyapti, restoranda kutib turibdi',
  BREAKDOWN: 'Yo‘lda qoldi (transport buzildi yoki avariya)',
};
export const COURIER_HELP = 'COURIER_HELP';
/** The same call for help again within this time is one call: a repeated tap does not ring the administrators twice. */
export const HELP_REPEAT_MS = 3 * 60_000;
const ACTIVE = ['ASSIGNED', 'PICKED_UP'];

export async function askCourierHelp(input: { courierId: string; deliveryId: string; reason: CourierHelpReason; now?: Date }): Promise<{ changed: boolean }> {
  const now = input.now ?? new Date();
  const told = await db.$transaction(async tx => {
    // Somebody else's delivery and an unknown one look the same.
    const mine = await tx.courierDelivery.findFirst({ where: { id: input.deliveryId, courierId: input.courierId }, select: { orderId: true } });
    if (!mine) throw new Error('YETKAZISH_TOPILMADI');
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${mine.orderId} FOR UPDATE`;
    const d = await tx.courierDelivery.findFirstOrThrow({
      where: { id: input.deliveryId },
      select: {
        status: true, courierId: true, courier: { select: { name: true, phone: true } },
        order: { select: { id: true, code: true, status: true, phoneSnapshot: true, restaurant: { select: { name: true, pickupPhone: true } } } },
      },
    });
    if (d.courierId !== input.courierId || !ACTIVE.includes(d.status)) throw new Error('YETKAZISH_ESKIRGAN');
    const recent = await tx.orderEvent.findMany({
      where: { orderId: d.order.id, action: COURIER_HELP, createdAt: { gt: new Date(now.getTime() - HELP_REPEAT_MS) } }, select: { details: true },
    });
    if (recent.some(e => (e.details as { reason?: string } | null)?.reason === input.reason)) return null;
    await tx.orderEvent.create({
      data: {
        orderId: d.order.id, actorTelegramId: input.courierId, actorType: 'COURIER', action: COURIER_HELP,
        fromStatus: d.order.status, toStatus: d.order.status, details: { deliveryId: input.deliveryId, reason: input.reason }, createdAt: now,
      },
    });
    return d;
  });
  if (!told) return { changed: false };
  const phone = (p: string | null | undefined): string => (p ? ` ${escapeHtml(p)}` : '');
  await notifyAdmins(
    `🆘 <b>Kuryer yordam so‘radi</b> #${told.order.code}: ${LABEL[input.reason]}.\n` +
      `Kuryer: ${escapeHtml(told.courier?.name ?? '')}${phone(told.courier?.phone)}\n` +
      `Restoran: ${escapeHtml(told.order.restaurant.name)}${phone(told.order.restaurant.pickupPhone)}\n` +
      `Mijoz:${phone(told.order.phoneSnapshot)}`,
  ).catch(() => undefined);
  return { changed: true };
}
