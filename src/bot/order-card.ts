import { effectiveTotalSom } from '../modules/order-shortage/state.js';
import type { Telegraf } from 'telegraf';
import type { RestaurantKind } from '@prisma/client';
import { db } from '../lib/db.js';
import { placeText } from '../lib/place-kind.js';
import { MAX_ATTEMPTS, notificationKey, sendOnce, type NotifyOutcome, type Sender } from '../lib/notify-once.js';
import { customerStage, platformLineOf } from '../modules/miniapp/views.js';
import { closeReasonNote, customerCloseReason } from '../modules/restaurant/close-reason.js';
import { taxiStage } from '../modules/taxi/workflow.js';
import { openOrderKeyboard } from './miniapp-launch.js';

/**
 * The customer's order card in Telegram (owner request 2026-12-12): the first good news about an order ("paid" / "accepted") carries the dishes, the
 * sum and a progress line, and that one message is then edited as the order moves on. An edit makes no sound, so every later news item is still
 * sent as its own short message; the card never replaces one.
 *
 * Plain Telegram HTML on purpose: Bot API 10.1 "rich messages" (tables) are shown as "unsupported" by some current apps, and this one says
 * whether the money arrived. The bookkeeping lives in NotificationLog (kind `order-card` = the message, `order-card-edit` = one row per edit), so
 * restarts and parallel workers do not repeat anything. Switch off: ORDER_CARD=false (the old one-line texts).
 */
export const orderCardEnabled = (env: NodeJS.ProcessEnv = process.env): boolean => env.ORDER_CARD?.trim().toLowerCase() !== 'false';

export const CARD_KIND = 'order-card';
export const CARD_EDIT_KIND = 'order-card-edit';
/** How long a card keeps following its order. */
const FOLLOW_MS = 24 * 3600_000;
const MAX_LINES = 12;

const fmt = new Intl.NumberFormat('uz-UZ');
const som = (n: number): string => `${fmt.format(n)} so‘m`;
const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** PAID = money is settled and the restaurant has not accepted yet; ON_WAY also means "ready, come and take it" for a pickup. */
export type CardState = 'PAID' | 'COOKING' | 'ON_WAY' | 'DONE' | 'CANCEL_ASKED' | 'HELP' | 'CANCELLED';

export interface CardOrder {
  code: string; status: string; deliveryMode: string; prepChosenMinutes: number | null;
  rejectReason: string | null; cancelReason: string | null;
  shortages?: Array<{ status: string; refundSom: number; extraSom: number }>;
  totalSom: number; feeRuleCode: string | null; serviceFeeSom: number | null; courierFeeSom: number | null; taxiFareSom?: number | null; fareOnCardSom?: number | null; deliveryPreference?: string;
  restaurant: { name: string; kind?: RestaurantKind; pickupAddress: string | null };
  payment: { status: string; method: string } | null;
  taxiDispatches: Array<{ status: string }>;
  courierDeliveries: Array<{ status: string }>;
  items: Array<{ name: string; quantity: number; subtotalSom: number }>;
}

/** The same stage the app shows (customerStage), folded into the card's few steps. "Cooking" only after the restaurant accepted (owner decision 2026-10-31). */
export function cardState(o: Omit<CardOrder, 'items'>): CardState {
  const courier = o.courierDeliveries[0]?.status ?? null;
  const taxi = o.taxiDispatches[0];
  const stage = customerStage(o.status, o.payment?.status ?? null, taxi ? taxiStage(taxi.status) : null, new Date(),
    o.deliveryMode === 'SELF', o.deliveryMode === 'PICKUP', courier);
  switch (stage) {
    case 'DELIVERED': return 'DONE';
    case 'CANCELLED': case 'EXPIRED': return 'CANCELLED';
    case 'CANCELLATION_REQUESTED': return 'CANCEL_ASKED';
    case 'NEEDS_HELP': return 'HELP';
    case 'SELF_DELIVERY': case 'PICKUP_READY': case 'COURIER_ON_WAY': case 'TAXI_SENT': return 'ON_WAY';
    default: {
      const accepted = o.status === 'READY' || (o.payment?.method === 'CASH' ? o.payment.status === 'CASH_ACCEPTED' : o.prepChosenMinutes !== null);
      return accepted ? 'COOKING' : 'PAID';
    }
  }
}

function headline(o: CardOrder, state: CardState): string {
  const c = `#${o.code}`;
  switch (state) {
    case 'PAID': return `✅ ${c}: to‘lov qabul qilindi. Restoran buyurtmani qabul qilishini kutyapmiz.`;
    case 'COOKING': return `👨‍🍳 ${c}: restoran buyurtmani qabul qildi, tayyorlanmoqda.`;
    case 'ON_WAY': return o.deliveryMode === 'PICKUP'
      ? `🛍 ${c}: buyurtmangiz tayyor, olib keting.${o.restaurant.pickupAddress?.trim() ? ` Manzil: ${o.restaurant.pickupAddress.trim()}` : ''}`
      : o.deliveryMode === 'SELF' ? `🚶 ${c}: buyurtmangiz tayyor, restoran uni o‘zi olib boradi.` : `🚕 ${c}: buyurtmangiz yo‘lda.`;
    case 'DONE': return o.deliveryMode === 'PICKUP' ? `✅ ${c}: buyurtma berildi. Yoqimli ishtaha!` : `✅ ${c}: buyurtma yetkazildi. Yoqimli ishtaha!`;
    case 'CANCEL_ASKED': return `⏳ ${c}: bekor qilish so‘rovi ko‘rib chiqilmoqda.`;
    case 'HELP': return `⚠️ ${c}: yetkazishda muammo bor, administrator yordami kerak.`;
    case 'CANCELLED': return `❌ ${c}: buyurtma bekor qilindi.${closeReasonNote(customerCloseReason(o))}`;
  }
}

const STEP: Partial<Record<CardState, number>> = { PAID: 1, COOKING: 2, ON_WAY: 3, DONE: 4 };

/** Done steps are ticked, the current one is bold, the rest are empty circles. A cancelled or stuck order has no progress line: its headline says it all. */
function progress(o: CardOrder, state: CardState): string[] {
  const at = STEP[state];
  if (!at) return [];
  const pickup = o.deliveryMode === 'PICKUP';
  const steps = [o.payment?.method === 'CASH' ? 'Qabul qilindi' : 'To‘landi', o.restaurant.kind === 'SHOP' ? 'Yig‘ilmoqda' : 'Tayyorlanmoqda', pickup ? 'Olib ketishga tayyor' : 'Yo‘lda', pickup ? 'Berildi' : 'Yetkazildi'];
  return steps.map((name, i) => (i + 1 < at || at === steps.length ? `✅ ${name}` : i + 1 === at ? (at === 1 ? `✅ <b>${name}</b>` : `🟢 <b>${name}</b>`) : `⚪️ ${name}`));
}

/** `news` replaces the headline when the card is first sent: the exact text the customer always got for that status. */
export function renderOrderCard(o: CardOrder, news?: string): string {
  const state = cardState(o);
  const kind = o.restaurant.kind ?? 'RESTAURANT';
  const shown = o.items.slice(0, MAX_LINES);
  const platform = platformLineOf(o.feeRuleCode, o.serviceFeeSom);
  const steps = progress(o, state);
  // Nothing is promised while the restaurant may still bring it on foot, for free.
  const atDoor = o.deliveryPreference === 'WALK_OK' && o.deliveryMode === 'TAXI' && !o.taxiDispatches.length ? null : o.taxiFareSom ?? null; // the price of the way, handed over at the door: never a part of the sum
  const onCard = o.payment?.method === 'CASH' ? null : o.fareOnCardSom ?? null; // paid by card with the food
  const way = o.deliveryMode === 'COURIER' && o.courierFeeSom !== null && atDoor === null ? o.courierFeeSom : onCard;
  const door = atDoor === null || onCard === null ? atDoor : atDoor > onCard ? atDoor - onCard : null;
  return [
    escapeHtml(news ?? placeText(kind, headline(o, state))),
    '',
    `${kind === 'SHOP' ? '🛒' : '🍽'} <b>${escapeHtml(o.restaurant.name)}</b>`,
    ...shown.map(i => `${i.quantity} × ${escapeHtml(i.name.slice(0, 80))} — ${i.subtotalSom > 0 ? som(i.subtotalSom) : 'bepul'}`),
    ...(o.items.length > shown.length ? [`… yana ${o.items.length - shown.length} xil`] : []),
    ...(platform && platform.chargedSom > 0 ? [`Platforma xizmati — ${som(platform.chargedSom)}`] : []),
    ...(way !== null ? [`Yetkazish — ${som(way)}`] : []),
    `<b>Jami: ${som(effectiveTotalSom(o) + (way ?? 0))}</b>`,
    ...(o.payment?.method === 'CASH' && state !== 'DONE' && state !== 'CANCELLED' ? [placeText(kind, `💵 Naqd: ${o.deliveryMode === 'PICKUP' ? 'restoran kassasiga' : o.deliveryMode === 'COURIER' ? 'kuryerga' : o.deliveryMode === 'SELF' ? 'restoran xodimiga' : 'haydovchiga'} berasiz.`)] : []),
    ...(door !== null && (o.deliveryMode === 'TAXI' || o.deliveryMode === 'COURIER') ? [onCard === null ? `Yo‘l haqi ${som(door)}, uni kuryerga berasiz.` : `Manzil o‘zgargani uchun kuryerga yana ${som(door)} berasiz.`] : o.deliveryMode === 'TAXI' && way === null ? ['Taksi haqi bunga kirmaydi.'] : []),
    ...(steps.length ? ['', ...steps] : []),
  ].join('\n');
}

const stateSelect = {
  id: true, code: true, status: true, deliveryMode: true, prepChosenMinutes: true, rejectReason: true, cancelReason: true,
  totalSom: true, feeRuleCode: true, serviceFeeSom: true, courierFeeSom: true, taxiFareSom: true, fareOnCardSom: true, deliveryPreference: true,
  restaurant: { select: { name: true, kind: true, pickupAddress: true } },
  customer: { select: { telegramUserId: true } },
  shortages: { select: { status: true, refundSom: true, extraSom: true } },
  payment: { select: { status: true, method: true } },
  taxiDispatches: { orderBy: { attemptNo: 'desc' as const }, take: 1, select: { status: true } },
  courierDeliveries: { orderBy: { createdAt: 'desc' as const }, take: 1, select: { status: true } },
} as const;
const itemSelect = { where: { supersededAt: null }, select: { name: true, quantity: true, subtotalSom: true } } as const;

/** Numbered, because a state can come back (a refused cancellation returns the order to the kitchen). */
const editKey = (orderId: string, chatId: string, n: number, state: CardState): string => notificationKey(CARD_EDIT_KIND, orderId, chatId, n, state);
const cardExtra = (orderId: string) => ({ parse_mode: 'HTML' as const, ...openOrderKeyboard(orderId) });

/**
 * The customer's message for one order status: as the order's card when it has none yet, otherwise as a short text. The de-duplication key is the one
 * the plain texts always used, so switching the card on or off never repeats a message.
 */
export async function sendCustomerNews(bot: Sender, input: { orderId: string; status: string; chatId: string; text: string; card: boolean }): Promise<NotifyOutcome> {
  const key = notificationKey('order-customer', input.orderId, input.status, input.chatId);
  const base = { key, chatId: input.chatId, orderId: input.orderId };
  if (input.card && orderCardEnabled()) {
    const existing = await db.notificationLog.findFirst({ where: { orderId: input.orderId, chatId: input.chatId, kind: CARD_KIND }, select: { dedupeKey: true } });
    if (!existing || existing.dedupeKey === key) {
      const order = await db.order.findUnique({ where: { id: input.orderId }, select: { ...stateSelect, items: itemSelect } });
      if (order) {
        const outcome = await sendOnce(bot, { ...base, kind: CARD_KIND, text: renderOrderCard(order, input.text), extra: cardExtra(input.orderId) });
        if (outcome === 'SENT') { // the card already shows this state: without the row the next sync would edit it straight away and drop the news text
          await db.notificationLog.createMany({ skipDuplicates: true, data: [{ dedupeKey: editKey(input.orderId, input.chatId, 0, cardState(order)), kind: CARD_EDIT_KIND, chatId: input.chatId, orderId: input.orderId, sentAt: new Date() }] });
        }
        return outcome;
      }
    }
  }
  return sendOnce(bot, { ...base, kind: 'order-customer', text: input.text, extra: openOrderKeyboard(input.orderId) });
}

/** An "edit" wearing the Sender shape, so it goes through the same lease / retry / give-up protocol as a message. */
export const editorOf = (bot: Telegraf<any>, messageId: number): Sender => ({ telegram: { sendMessage: async (chatId, text, extra) => {
  try { await bot.telegram.editMessageText(chatId, messageId, undefined, text, extra); }
  catch (err) {
    // Already showing this text, or the customer deleted the card: nothing left to do, and the news itself went out as its own message.
    if (!/not modified|message to edit not found|can't be edited|MESSAGE_ID_INVALID/i.test(err instanceof Error ? err.message : '')) throw err;
  }
  return { message_id: messageId };
} } });

/** Brings every recent card up to date with its order. Cheap when nothing changed; safe to run as often as the notifier does. */
export async function syncOrderCards(bot: Telegraf<any>, now = new Date(), onlyOrderIds?: string[]): Promise<number> {
  if (!orderCardEnabled()) return 0;
  const orders = await db.order.findMany({
    where: { createdViaBot: true, isDemo: false, createdAt: { gte: new Date(now.getTime() - FOLLOW_MS) }, customer: { telegramUserId: { not: null } },
      ...(onlyOrderIds ? { id: { in: onlyOrderIds } } : {}) },
    orderBy: { createdAt: 'desc' }, take: 300, select: stateSelect,
  });
  if (!orders.length) return 0;
  const logs = await db.notificationLog.findMany({
    where: { orderId: { in: orders.map(o => o.id) }, kind: { in: [CARD_KIND, CARD_EDIT_KIND] } },
    orderBy: { sentAt: 'asc' }, select: { orderId: true, chatId: true, kind: true, dedupeKey: true, sentAt: true, telegramMessageId: true, attempts: true },
  });
  let edited = 0;
  for (const o of orders) {
    const mine = logs.filter(l => l.orderId === o.id && l.chatId === o.customer.telegramUserId);
    const card = mine.find(l => l.kind === CARD_KIND && l.sentAt && l.telegramMessageId);
    if (!card) continue;
    const state = cardState(o);
    const edits = mine.filter(l => l.kind === CARD_EDIT_KIND && l.sentAt);
    const last = edits.at(-1);
    if (last?.dedupeKey.endsWith(`:${state}`)) continue;
    const key = editKey(o.id, card.chatId, edits.length, state);
    if (mine.some(l => l.dedupeKey === key && !l.sentAt && l.attempts >= MAX_ATTEMPTS)) continue;
    try {
      const items = await db.orderItem.findMany({ where: { orderId: o.id, supersededAt: null }, select: itemSelect.select });
      const outcome = await sendOnce(editorOf(bot, card.telegramMessageId!), { key, kind: CARD_EDIT_KIND, chatId: card.chatId, orderId: o.id,
        text: renderOrderCard({ ...o, items }), extra: cardExtra(o.id) }, now);
      if (outcome === 'SENT') edited++;
    } catch (err) {
      console.error(`[ORDER CARD] #${o.code}:`, err instanceof Error ? err.message : err);
    }
  }
  return edited;
}
