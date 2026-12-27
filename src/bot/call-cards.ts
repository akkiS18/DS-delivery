import { createHash } from 'node:crypto';
import { Markup, type Context, type Telegraf } from 'telegraf';
import { db } from '../lib/db.js';
import { MAX_ATTEMPTS, notificationKey, sendOnce, type Sender } from '../lib/notify-once.js';
import { getQuietHours, inQuietHours } from '../modules/admin-attention/service.js';
import { effectiveTotalSom } from '../modules/order-shortage/state.js';
import { mapLinks } from '../modules/taxi/map-links.js';
import { withAdminTopic } from './admin-topics.js';
import { dangerButton, okButton } from './buttons.js';
import { cardState, editorOf, type CardOrder, type CardState } from './order-card.js';

/**
 * "Telefon kartasi" (owner request 2026-12-27): his SIM card is in an iPhone, where DS Admin does not run, so everything needed to phone about an order
 * comes to him in Telegram: restaurant, customer and courier numbers, the address and a map link. One message per order, edited as the order moves on.
 *
 * Only the FIRST administrator (SUPPORT_ADMIN_1_TELEGRAM_ID) gets it, never the second one. He switches it with /telefon; ADMIN_CALL_CARDS=false is
 * the kill switch. Numbers are written as +998901234567 without spaces: Telegram makes exactly that a link that opens the phone's dialler (a bot button
 * cannot hold a tel: link).
 */
export const CALL_CARD_KIND = 'call-card';
export const CALL_CARD_EDIT_KIND = 'call-card-edit';
const SETTING_KEY = 'admin_call_cards';
const FOLLOW_MS = 24 * 3600_000;
const MAX_LINES = 12;

export function callCardAdmin(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.ADMIN_CALL_CARDS?.trim().toLowerCase() === 'false') return null;
  const id = env.SUPPORT_ADMIN_1_TELEGRAM_ID?.trim() ?? '';
  return /^\d{1,20}$/.test(id) ? id : null;
}
export async function callCardsOn(): Promise<boolean> {
  return (await db.platformSetting.findUnique({ where: { key: SETTING_KEY }, select: { value: true } }))?.value !== 'off';
}

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const som = (n: number): string => `${String(n).replace(/\B(?=(\d{3})+$)/g, ' ')} so‘m`;

/** "+998 90 123-45-67", "998901234567" or "901234567" -> "+998901234567"; something that is not a phone stays as it was written. */
export function telText(raw: string | null | undefined): string | null {
  const text = raw?.trim();
  if (!text) return null;
  const digits = text.replace(/\D/g, '');
  if (digits.length === 9) return `+998${digits}`;
  return digits.length >= 10 && digits.length <= 15 ? `+${digits}` : text;
}

export interface CallOrder extends Omit<CardOrder, 'restaurant' | 'courierDeliveries' | 'taxiDispatches'> {
  addressText: string; deliveryLat: number | null; deliveryLng: number | null; phoneSnapshot: string | null;
  restaurant: { name: string; pickupAddress: string | null; pickupPhone: string | null; pickupPhone2: string | null; pickupLat: number | null; pickupLng: number | null };
  customer: { displayName: string | null; phone: string | null };
  courierDeliveries: Array<{ status: string; courier: { name: string; phone: string } | null }>;
  taxiDispatches: Array<{ status: string; taxiCompany: { name: string } }>;
}

function stateText(o: CallOrder, state: CardState): string {
  switch (state) {
    case 'PAID': return o.payment?.method === 'CASH' ? 'naqd, restoran hali qabul qilmadi' : 'to‘langan, restoran hali qabul qilmadi';
    case 'COOKING': return o.status === 'READY' ? 'taom tayyor, hali olib ketilmadi' : 'tayyorlanmoqda';
    case 'ON_WAY': return o.deliveryMode === 'PICKUP' ? 'tayyor, mijoz olib ketadi' : 'yo‘lda';
    case 'DONE': return o.deliveryMode === 'PICKUP' ? 'mijozga berildi' : 'yetkazildi';
    case 'CANCEL_ASKED': return 'bekor qilish so‘ralgan';
    case 'HELP': return 'yetkazishda muammo, yordam kerak';
    case 'CANCELLED': return 'bekor qilindi';
  }
}

/** Who to phone, with the numbers. */
export function contactLines(o: Pick<CallOrder, 'restaurant' | 'customer' | 'phoneSnapshot' | 'courierDeliveries' | 'taxiDispatches' | 'deliveryMode'>): string[] {
  const phones = [...new Set([telText(o.restaurant.pickupPhone), telText(o.restaurant.pickupPhone2)].filter((p): p is string => p !== null))];
  const courier = o.deliveryMode === 'COURIER' ? o.courierDeliveries[0]?.courier ?? null : null;
  const taxi = o.deliveryMode === 'TAXI' ? o.taxiDispatches[0]?.taxiCompany.name ?? null : null;
  const none = 'telefon raqami yo‘q';
  return [
    `🍽 ${escapeHtml(o.restaurant.name)}: ${phones.length ? phones.map(escapeHtml).join(', ') : none}`,
    `👤 Mijoz${o.customer.displayName ? ` ${escapeHtml(o.customer.displayName.slice(0, 60))}` : ''}: ${escapeHtml(telText(o.phoneSnapshot ?? o.customer.phone) ?? none)}`,
    ...(courier ? [`🛵 Kuryer ${escapeHtml(courier.name)}: ${escapeHtml(telText(courier.phone) ?? none)}`] : []),
    ...(taxi ? [`🚕 Taksi: ${escapeHtml(taxi)}`] : []), // the operator's number is not stored anywhere
  ];
}

export function renderCallCard(o: CallOrder): string {
  const way = o.deliveryMode === 'COURIER' ? o.courierFeeSom : o.deliveryMode === 'TAXI' ? o.taxiFareSom ?? null : null;
  const cash = o.payment?.method === 'CASH';
  const shown = o.items.slice(0, MAX_LINES);
  return [
    `📞 <b>#${escapeHtml(o.code)}</b>: ${stateText(o, cardState(o))}`,
    '',
    ...contactLines(o),
    '',
    ...(o.deliveryMode === 'PICKUP' ? [] : [`📍 ${escapeHtml(o.addressText.slice(0, 300))}`]),
    `💰 Taom ${som(effectiveTotalSom(o))}, ${cash ? 'naqd' : 'karta'}`,
    ...(way !== null ? [`🛣 Yo‘l haqi ${som(way)}`] : []),
    '',
    ...shown.map(i => `${i.quantity} × ${escapeHtml(i.name.slice(0, 80))}`),
    ...(o.items.length > shown.length ? [`… yana ${o.items.length - shown.length} xil`] : []),
  ].join('\n');
}

function cardExtra(o: CallOrder) {
  const home = o.deliveryMode === 'PICKUP' ? null : mapLinks(o.deliveryLat, o.deliveryLng);
  const kitchen = mapLinks(o.restaurant.pickupLat, o.restaurant.pickupLng);
  const row = [...(home ? [Markup.button.url('📍 Mijoz xaritada', home.google)] : []), ...(kitchen ? [Markup.button.url('🍽 Restoran xaritada', kitchen.google)] : [])];
  return { parse_mode: 'HTML' as const, link_preview_options: { is_disabled: true }, ...(row.length ? Markup.inlineKeyboard([row]) : {}) };
}

const select = {
  id: true, code: true, status: true, deliveryMode: true, prepChosenMinutes: true, rejectReason: true, cancelReason: true,
  totalSom: true, feeRuleCode: true, serviceFeeSom: true, courierFeeSom: true, taxiFareSom: true,
  addressText: true, deliveryLat: true, deliveryLng: true, phoneSnapshot: true,
  restaurant: { select: { name: true, pickupAddress: true, pickupPhone: true, pickupPhone2: true, pickupLat: true, pickupLng: true } },
  customer: { select: { displayName: true, phone: true } },
  shortages: { select: { status: true, refundSom: true, extraSom: true } },
  payment: { select: { status: true, method: true } },
  taxiDispatches: { orderBy: { attemptNo: 'desc' as const }, take: 1, select: { status: true, taxiCompany: { select: { name: true } } } },
  courierDeliveries: { orderBy: { createdAt: 'desc' as const }, take: 1, select: { status: true, courier: { select: { name: true, phone: true } } } },
  items: { where: { supersededAt: null }, orderBy: { id: 'asc' as const }, select: { name: true, quantity: true, subtotalSom: true } },
} as const;

const REAL = { createdViaBot: true, isDemo: false, paymentIsTest: false } as const;
const CLOSED = ['COMPLETED', 'DELIVERY_ASSUMED', 'CUSTOMER_CANCELLED', 'RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED', 'PAYMENT_EXPIRED', 'CANCELLED', 'FAILED'] as const;
/** A running order somebody may have to be phoned about. An unpaid card order is only an open checkout: no card for it. */
const LIVE = { ...REAL, status: { notIn: [...CLOSED] }, NOT: { status: 'PAYMENT_PENDING' as const, OR: [{ payment: { is: null } }, { payment: { isNot: { method: 'CASH' } } }] } };

/** The text's fingerprint names the edit: whatever changed (state, courier, address, sum) is drawn once, and unchanged text is never sent again. */
const printOf = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 12);

/** Sends the card of every new live order and brings the sent ones up to date. Safe to run as often as the notifier does. */
export async function syncCallCards(bot: Telegraf<any>, now = new Date(), onlyOrderIds?: string[]): Promise<number> {
  const admin = callCardAdmin();
  if (!admin || !(await callCardsOn())) return 0;
  const since = { gte: new Date(now.getTime() - FOLLOW_MS) };
  const logs = await db.notificationLog.findMany({
    where: { chatId: admin, kind: { in: [CALL_CARD_KIND, CALL_CARD_EDIT_KIND] }, createdAt: since, ...(onlyOrderIds ? { orderId: { in: onlyOrderIds } } : {}) },
    orderBy: { sentAt: 'asc' }, select: { orderId: true, kind: true, dedupeKey: true, sentAt: true, telegramMessageId: true, attempts: true },
  });
  const known = [...new Set(logs.map(l => l.orderId).filter((id): id is string => id !== null))];
  const orders = await db.order.findMany({
    where: { ...(onlyOrderIds ? { id: { in: onlyOrderIds } } : {}), createdAt: since, OR: [LIVE, { id: { in: known } }] },
    orderBy: { createdAt: 'asc' }, take: 200, select,
  });
  if (!orders.length) return 0;
  const silent = inQuietHours(await getQuietHours(), now);
  let done = 0;
  for (const o of orders) {
    try {
      const text = renderCallCard(o);
      const mine = logs.filter(l => l.orderId === o.id);
      const card = mine.find(l => l.kind === CALL_CARD_KIND && l.sentAt && l.telegramMessageId);
      if (!card) {
        if ((CLOSED as readonly string[]).includes(o.status)) continue;
        const outcome = await sendOnce(withAdminTopic(bot as unknown as Sender, 'ATTENTION'), { key: notificationKey(CALL_CARD_KIND, o.id, admin), kind: CALL_CARD_KIND,
          chatId: admin, orderId: o.id, text, extra: { ...cardExtra(o), ...(silent ? { disable_notification: true } : {}) } }, now);
        if (outcome !== 'SENT') continue;
        done++;
        await db.notificationLog.createMany({ skipDuplicates: true, data: [{ dedupeKey: notificationKey(CALL_CARD_EDIT_KIND, o.id, admin, 0, printOf(text)), kind: CALL_CARD_EDIT_KIND, chatId: admin, orderId: o.id, sentAt: new Date() }] });
        continue;
      }
      const edits = mine.filter(l => l.kind === CALL_CARD_EDIT_KIND && l.sentAt);
      const print = printOf(text);
      if (edits.at(-1)?.dedupeKey.endsWith(`:${print}`)) continue;
      const key = notificationKey(CALL_CARD_EDIT_KIND, o.id, admin, edits.length, print);
      if (mine.some(l => l.dedupeKey === key && l.attempts >= MAX_ATTEMPTS)) continue;
      if (await sendOnce(editorOf(bot, card.telegramMessageId!), { key, kind: CALL_CARD_EDIT_KIND, chatId: admin, orderId: o.id, text, extra: cardExtra(o) }, now) === 'SENT') done++;
    } catch (err) {
      console.error(`[CALL CARD] #${o.code}:`, err instanceof Error ? err.message : err);
    }
  }
  return done;
}

const CODE = /#([A-Z0-9]{4,8})(?![A-Za-z0-9])/;
/**
 * An alert about an order ("kuryer topilmadi", "restoran körmadi") gets the numbers to phone, for the owner of the cards only. Anything that goes wrong
 * here returns the alert as it was: an alert is never lost because of its extra lines.
 */
export async function withContacts(chatId: string, html: string): Promise<string> {
  try {
    const code = CODE.exec(html)?.[1];
    if (!code || chatId !== callCardAdmin() || !(await callCardsOn())) return html;
    const o = await db.order.findUnique({ where: { code }, select });
    if (!o || (CLOSED as readonly string[]).includes(o.status)) return html;
    return `${html}\n\n${contactLines(o).join('\n')}`;
  } catch (err) {
    console.error('[CALL CARD] contacts:', err instanceof Error ? err.message : err);
    return html;
  }
}

const switchKeyboard = (on: boolean) => Markup.inlineKeyboard([[on ? dangerButton('Kartalarni o‘chirish', 'callcards:off') : okButton('Kartalarni yoqish', 'callcards:on')]]);

/** /telefon: the numbers of every running order right now, and the switch. Silent for everyone but the first administrator. */
export function registerCallCardHandlers<C extends Context>(bot: Telegraf<C>): void {
  const allowed = (ctx: Context): boolean => ctx.chat?.type === 'private' && ctx.from !== undefined && String(ctx.from.id) === callCardAdmin();
  bot.command('telefon', async ctx => {
    if (!allowed(ctx)) return;
    const orders = await db.order.findMany({ where: { ...LIVE, createdAt: { gte: new Date(Date.now() - FOLLOW_MS) } }, orderBy: { createdAt: 'desc' }, take: 10, select });
    for (const o of orders.reverse()) await ctx.reply(renderCallCard(o), cardExtra(o));
    const on = await callCardsOn();
    await ctx.reply(`${orders.length ? `Faol buyurtmalar: ${orders.length} ta.` : 'Hozir faol buyurtma yo‘q.'}\nTelefon kartalari ${on ? 'yoqilgan: har yangi buyurtma raqamlari shu yerga keladi.' : 'o‘chirilgan.'}`, switchKeyboard(on));
  });
  bot.action(/^callcards:(on|off)$/, async ctx => {
    if (!allowed(ctx)) { await ctx.answerCbQuery(); return; }
    const value = ctx.match[1]!;
    await db.platformSetting.upsert({ where: { key: SETTING_KEY }, create: { key: SETTING_KEY, value, updatedBy: String(ctx.from!.id) }, update: { value, updatedBy: String(ctx.from!.id) } });
    await ctx.answerCbQuery(value === 'on' ? 'Yoqildi' : 'O‘chirildi');
    await ctx.editMessageText(`Telefon kartalari ${value === 'on' ? 'yoqildi: har yangi buyurtma raqamlari shu yerga keladi.' : 'o‘chirildi. Qayta yoqish: /telefon'}`, switchKeyboard(value === 'on'));
  });
}
