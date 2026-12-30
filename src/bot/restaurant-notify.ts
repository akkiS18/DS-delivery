import { Markup, type Telegraf } from 'telegraf';
import { db } from '../lib/db.js';
import { staffOrderPresentation } from './restaurant.js';
import { expireWaitingOrders } from '../modules/restaurant/acceptance.js';
import { deliverRefundNotices } from './refunds.js';
import { resumeTimedPauses } from '../modules/restaurant-operations/pause.js';
import { placeText } from '../lib/place-kind.js';
import { restaurantTelegramEnabled } from '../lib/features.js';
import { isDelivered, notificationKey, sendOnce } from '../lib/notify-once.js';
import { autoAdvanceMockOrders, autoConfirmRealOrders } from '../modules/restaurant-orders/auto.js';
import { deliverAutoConfirmRefusals, deliverOfflineRestaurantAlerts, deliverPaidOrderAlerts } from './restaurant-alert.js';
import { deliverRestaurantPushAlerts } from '../modules/push/restaurant-push.js';
import { deliverChatPushes } from '../modules/restaurant-chat/push.js';
import { sweepShortages } from '../modules/order-shortage/service.js';
import { deliverFeedbackPings, deliverShortageNotices, deliverShortagePushes } from './shortage-notify.js';
import { deliverCustomerPushes } from '../modules/push/customer-push.js';
import { autoConfirmReservations, expireReservations } from '../modules/reservations/service.js';
import { deliverReservationNotices } from './reservation-notify.js';
import { sendCustomerNews, syncOrderCards } from './order-card.js';
import { syncCallCards } from './call-cards.js';
import { sweepDemoOrders } from '../modules/restaurant-orders/demo.js';
import { sweepTaxiDemoRequests } from '../modules/taxi-app/demo.js';
import { CASH_CANCEL_NOTICE_MS, closeReasonNote, customerCloseReason } from '../modules/restaurant/close-reason.js';

/** At-least-once delivery: Telegram sends can repeat after a process crash.
 *  Buttons are guarded with DB compare-and-swap and therefore safe on retry.
 */
export function startRestaurantOrderNotifier(bot: Telegraf<any>): () => void {
  let busy = false;
  let stopped = false;
  const run = async () => {
    if (stopped || busy) return;
    busy = true;
    try {
      await resumeTimedPauses(); // "Tanaffus: 1 soat" is over: the restaurant takes orders again
      await expireWaitingOrders(); // response timeout sweep (idempotent)
      await sweepTaxiDemoRequests(); // the same for the taxi operator's fake request
      await sweepDemoOrders(); // admin "sinov" orders: old ones and ones marked ready a few minutes ago are deleted (nothing stays in history)
      await autoAdvanceMockOrders(); // MOCK-only: safe test payments move on to cooking by themselves (restart-safe sweep)
      await deliverAutoConfirmRefusals(bot, (await autoConfirmRealOrders()).refused); // Stage 8D: Gmail-matched REAL payments confirm themselves; only refusals reach an admin
      await deliverRefundNotices(bot); // Stage 6A: refund request / decision / sent notices
      await expireReservations(); // unpaid table reservations whose payment window has passed
      await autoConfirmReservations(); // a matched deposit books the table (same policy as an order's payment)
      await sweepShortages(); // "a dish ran out": the paid difference changes the order, an unpaid one goes back to the question
      await deliverShortageNotices(bot); // the customer is asked in Telegram too
      await deliverFeedbackPings(bot); // "the restaurant answered you", without the text
      await deliverReservationNotices(bot); // "money arrived, table booked" to the restaurant's Telegram staff (the app shows it too)
      await deliverPaidOrderAlerts(bot); // Stage 8C: "open the app" alert for the restaurant staff (no push yet)
      try { await deliverRestaurantPushAlerts(); }
      catch (err) { console.error('[RESTAURANT PUSH]', err instanceof Error ? err.message : err); }
      try { await deliverChatPushes(); } // restaurant app: an unread message from DS or a customer
      catch (err) { console.error('[CHAT PUSH]', err instanceof Error ? err.message : err); }
      try { await deliverShortagePushes(); } // customer APK: a dish ran out; restaurant app: the customer answered
      catch (err) { console.error('[SHORTAGE PUSH]', err instanceof Error ? err.message : err); }
      try { await deliverCustomerPushes(); } // customer APK: food is ready / the courier is here
      catch (err) { console.error('[CUSTOMER PUSH]', err instanceof Error ? err.message : err); }
      await deliverOfflineRestaurantAlerts(bot);
      const rows = await db.order.findMany({
        where: {
          createdViaBot: true, isDemo: false,
          OR: [
            { status: { in: ['WAITING_RESTAURANT', 'WAITING_CUSTOMER_CONSENT', 'CUSTOMER_CANCELLED', 'RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED', 'PAYMENT_MATCHED_UNVERIFIED', 'PAYMENT_CONFIRMED', 'PREPARING', 'READY'] } },
            // A cash order the restaurant cancelled after accepting (a paid one is told by the refund notice). Fresh ones only: old rows are never announced.
            { status: 'CANCELLED', cancelReason: { startsWith: 'RESTAURANT_' }, cancelledAt: { gte: new Date(Date.now() - CASH_CANCEL_NOTICE_MS) }, payment: { is: { method: 'CASH' } } },
          ],
        },
        orderBy: { updatedAt: 'desc' }, take: 200,
        include: {
          restaurant: { select: { staffTelegramUserId: true, staffLinkedAt: true, name: true, kind: true, pickupAddress: true } },
          customer: { select: { telegramUserId: true } },
          payment: { select: { method: true } },
        },
      });
      for (const order of rows) {
        if (stopped) break;
        const staffId = order.restaurant.staffTelegramUserId;
        // Skip old unchanged orders from before account linking; notify newly matched orders.
        const linkedBeforeOrder = Boolean(staffId && order.restaurant.staffLinkedAt && order.updatedAt >= order.restaurant.staffLinkedAt);
        if (restaurantTelegramEnabled() && linkedBeforeOrder && order.staffLastNotifiedStatus !== order.status && !['RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED', 'WAITING_CUSTOMER_CONSENT', 'CUSTOMER_CANCELLED', 'CANCELLED'].includes(order.status)) {
          try {
            const presentation = await staffOrderPresentation(staffId!, order.id);
            if (presentation) {
              const outcome = await sendOnce(bot, { key: notificationKey('order-staff', order.id, order.status, staffId!), kind: 'order-staff',
                chatId: staffId!, orderId: order.id, text: presentation.text, extra: presentation.markup });
              if (isDelivered(outcome)) await db.order.updateMany({ where: { id: order.id, status: order.status }, data: { staffLastNotifiedStatus: order.status } });
            }
          } catch (err) {
            console.error(`[STAFF NOTICE] #${order.code}:`, err instanceof Error ? err.message : err);
          }
        }
        const customerChat = order.customer.telegramUserId;
        // No Telegram link (Android guest): there is nobody to message. Settle the marker so the row is not retried every cycle; the app shows the status.
        if (!customerChat && order.customerLastNotifiedStatus !== order.status && ['WAITING_CUSTOMER_CONSENT', 'CUSTOMER_CANCELLED', 'CANCELLED', 'RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED', 'PAYMENT_CONFIRMED', 'PREPARING', 'READY'].includes(order.status)) {
          await db.order.updateMany({ where: { id: order.id, status: order.status }, data: { customerLastNotifiedStatus: order.status } });
          continue;
        }
        // Owner decision 2026-10-31: "being cooked" is told only after the restaurant accepted the order (its one-tap "Qabul qildim"). Not settled, so it goes out then.
        if (order.status === 'PREPARING' && order.prepChosenMinutes === null) continue;
        if (customerChat && ['CUSTOMER_CANCELLED', 'CANCELLED', 'RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED', 'PAYMENT_CONFIRMED', 'PREPARING', 'READY'].includes(order.status) && order.customerLastNotifiedStatus !== order.status) {
          const why = closeReasonNote(customerCloseReason(order));
          const messages: Record<string, string> = {
            CANCELLED: `❌ #${order.code}: restoran buyurtmani bekor qildi.${why} Hech narsa to‘lamaysiz.`,
            CUSTOMER_CANCELLED: `❌ #${order.code}: buyurtma bekor qilindi. Pul yubormang.`,
            RESTAURANT_REJECTED: `🚫 #${order.code}: restoran buyurtmani qabul qila olmadi.${why} Pul yubormang.`,
            RESTAURANT_EXPIRED: `⌛ #${order.code}: restoran vaqtida javob bermadi, buyurtma bekor bo‘ldi. Pul yubormang.`,
            // Cash: nothing was paid yet, the restaurant only accepted the order; the customer pays the driver.
            PAYMENT_CONFIRMED: order.payment?.method === 'CASH' ? `✅ #${order.code}: buyurtmangiz restoran tomonidan qabul qilindi. ${order.deliveryMode === 'PICKUP' ? 'Pulni restoranda kassaga naqd to‘laysiz.' : 'Pulni haydovchiga naqd to‘laysiz.'}`
              : order.payment?.method === 'CARD_MANUAL' ? `✅ #${order.code}: restoran to‘lovni tasdiqladi, buyurtma qabul qilindi.` // "Shirin": the confirming tap is also the acceptance
              : `✅ #${order.code}: to‘lov qabul qilindi. Restoran buyurtmani qabul qilishini kutyapmiz.`,
            PREPARING: `👨‍🍳 #${order.code}: restoran buyurtmani qabul qildi, tayyorlanmoqda.`,
          };
          // Walking delivery has no taxi "on the way" news, so the customer is told here that the restaurant brings it itself.
          if (order.status === 'READY' && order.deliveryMode === 'SELF') messages.READY = `🚶 #${order.code}: buyurtmangiz tayyor, restoran uni o‘zi olib boradi.`;
          // Pickup: the customer comes for it; no taxi news follows.
          if (order.status === 'READY' && order.deliveryMode === 'PICKUP') {
            const where = order.restaurant.pickupAddress?.trim();
            messages.READY = `🛍 #${order.code}: buyurtmangiz tayyor, ${order.restaurant.name} restoranidan olib keting.${where ? ` Manzil: ${where}` : ''}`;
          }
          if (!messages[order.status]) { // READY has no message of its own: the next news is "on the way"
            await db.order.updateMany({ where: { id: order.id, status: order.status }, data: { customerLastNotifiedStatus: order.status } });
            continue;
          }
          try {
            // The first good news comes as the order's card (dishes, sum, progress); it is then kept up to date by syncOrderCards below.
            const outcome = await sendCustomerNews(bot, { orderId: order.id, status: order.status, chatId: customerChat, text: placeText(order.restaurant.kind, messages[order.status]!),
              card: order.status === 'PAYMENT_CONFIRMED' || order.status === 'PREPARING' });
            if (isDelivered(outcome)) await db.order.updateMany({ where: { id: order.id, status: order.status }, data: { customerLastNotifiedStatus: order.status } });
          } catch (err) {
            console.error(`[CUSTOMER ORDER NOTICE] #${order.code}:`, err instanceof Error ? err.message : err);
          }
        }
      }
      try { await syncCallCards(bot); } // the owner's iPhone: numbers to phone about each order
      catch (err) { console.error('[CALL CARD]', err instanceof Error ? err.message : err); }
      await syncOrderCards(bot);
    } catch (err) {
      console.error('[RESTAURANT NOTIFIER]', err instanceof Error ? err.message : err);
    } finally { busy = false; }
  };
  const timer = setInterval(() => { void run(); }, 7_000);
  void run();
  return () => { stopped = true; clearInterval(timer); };
}
