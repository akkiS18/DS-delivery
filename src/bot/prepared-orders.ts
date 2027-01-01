import { Markup, type Context, type Telegraf } from 'telegraf';
import { db } from '../lib/db.js';
import { notificationKey, sendOnce, type Sender } from '../lib/notify-once.js';
import { cardOrdersToAnnounce, confirmPrepared, declinePrepared, preparedToAnnounce, type CustomerPrepared } from '../modules/admin-new-order/service.js';
import { CheckoutError } from '../modules/orders/service.js';
import type { PaymentEngineV3 } from '../modules/payment/engine.js';
import { dangerButton, okButton } from './buttons.js';
import { openOrderKeyboard } from './miniapp-launch.js';

/** An order the administrator put together for the customer: the message with the dishes and the sum, and the two answers to a cash one. */
const fmt = new Intl.NumberFormat('uz-UZ');
const som = (n: number): string => `${fmt.format(n)} so‘m`;
const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function preparedText(p: Pick<CustomerPrepared, 'restaurantName' | 'lines' | 'totalSom' | 'deliveryFeeSom' | 'delivery' | 'address'>): string {
  const food = p.lines.reduce((n, l) => n + l.subtotalSom, 0);
  return [
    '🧾 Siz uchun buyurtma tayyorlandi', '',
    `🍽 <b>${escapeHtml(p.restaurantName)}</b>`,
    ...p.lines.map(l => `${l.quantity} × ${escapeHtml(l.name.slice(0, 80))} — ${som(l.subtotalSom)}`),
    ...(p.totalSom > food ? [`Platforma xizmati — ${som(p.totalSom - food)}`] : []),
    ...(p.deliveryFeeSom !== null ? [`Yetkazish — ${som(p.deliveryFeeSom)}`] : []),
    `<b>Jami: ${som(p.totalSom + (p.deliveryFeeSom ?? 0))}</b>, naqd`,
    ...(p.delivery === 'TAXI' && p.deliveryFeeSom === null ? ['Yo‘l haqi bunga kirmaydi.'] : []),
    p.delivery === 'PICKUP' ? '🛍 O‘zingiz olib ketasiz' : `📍 ${escapeHtml(p.address ?? '')}`,
    '', 'Tasdiqlasangiz, buyurtma tayyorlashga beriladi.',
  ].join('\n');
}

export async function deliverPreparedOrders(bot: Sender): Promise<void> {
  for (const { chatId, prepared: p } of await preparedToAnnounce()) {
    await sendOnce(bot, { key: notificationKey('prepared-order', p.id, chatId), kind: 'prepared-order', chatId, text: preparedText(p),
      extra: { parse_mode: 'HTML', ...Markup.inlineKeyboard([[okButton('✅ Tasdiqlayman', `po:ok:${p.id}`), dangerButton('Kerak emas', `po:no:${p.id}`)]]) } });
  }
  for (const { chatId, orderId } of await cardOrdersToAnnounce()) {
    const o = await db.order.findUnique({ where: { id: orderId }, select: { code: true, restaurant: { select: { name: true } }, payment: { select: { amountTiyin: true } } } });
    if (!o?.payment) continue;
    await sendOnce(bot, { key: notificationKey('admin-made-order', orderId, chatId), kind: 'admin-made-order', chatId, orderId,
      text: `🧾 Siz uchun buyurtma tayyorlandi: #${o.code}, ${o.restaurant.name}.\nKartaga to‘lanadigan summa: ${som(Number(o.payment.amountTiyin / 100n))}.\nIlovada ochib to‘lang. To‘lov tushgach, tayyorlash boshlanadi.`, extra: openOrderKeyboard(orderId) });
  }
}

export function startPreparedOrderNotifier(bot: Sender): () => void {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await deliverPreparedOrders(bot); } catch (err) { console.error('[PREPARED ORDER]', err instanceof Error ? err.message : 'unknown error'); } finally { busy = false; }
  }, 5000);
  return () => clearInterval(timer);
}

const REFUSED: Record<string, string> = {
  TAYYOR_BUYURTMA_ESKIRGAN: 'Bu buyurtmaning vaqti o‘tgan yoki u bekor qilingan. Kerak bo‘lsa, administratorga yozing.',
  NARX_OZGARGAN: 'Narx o‘zgardi, shuning uchun buyurtma berilmadi. Administrator uni qayta tayyorlab beradi.',
  RESTORAN_YOPIQ: 'Restoran hozir yopiq, buyurtma berilmadi.', RESTORAN_BUYURTMA_QABUL_QILMAYDI: 'Restoran hozir buyurtma olmayapti, buyurtma berilmadi.',
  MAHSULOT_MAVJUD_EMAS: 'Taomlardan biri tugabdi, buyurtma berilmadi. Administratorga yozing.',
};

export function registerPreparedOrderActions<C extends Context>(bot: Telegraf<C>, engine: PaymentEngineV3): void {
  bot.action(/^po:(ok|no):([A-Za-z0-9_-]{1,64})$/, async ctx => {
    await ctx.answerCbQuery().catch(() => undefined);
    const owner = { telegramUserId: String(ctx.from!.id) }, id = ctx.match[2]!;
    const close = () => ctx.editMessageReplyMarkup(undefined).catch(() => undefined);
    try {
      if (ctx.match[1] === 'no') {
        const r = await declinePrepared(owner, id);
        await close();
        await ctx.reply(r === 'DECLINED' ? 'Tushunarli, buyurtma berilmadi.' : 'Bu tugma eskirgan.');
        return;
      }
      const made = await confirmPrepared(engine, owner, id);
      await close();
      if (!made) { await ctx.reply('Bu tugma eskirgan.'); return; }
      await ctx.reply(`✅ #${made.code}: buyurtma berildi. Restoran qabul qilishini kutyapmiz.`, openOrderKeyboard(made.orderId));
    } catch (err) {
      const code = err instanceof CheckoutError ? err.message : null;
      if (!code) console.error('[PREPARED ORDER]', err instanceof Error ? err.message : 'unknown error');
      if (code === 'TAYYOR_BUYURTMA_ESKIRGAN') await close();
      await ctx.reply((code && REFUSED[code]) ?? 'Buyurtmani berib bo‘lmadi. Administratorga yozing.');
    }
  });
}
