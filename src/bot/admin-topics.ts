import { db } from '../lib/db.js';

/**
 * Administrator messages sorted into topics of the private chat with the bot (Bot API 9.3 / 9.4): money, problems, customer questions.
 *
 * OFF unless ADMIN_TOPICS_ENABLED=true. Telegram only allows it after topic mode is switched on for the whole bot (@BotFather), and that switch
 * covers every user's chat, customers included: try it on a test bot first. While it is off, or whenever a topic cannot be made or used, the
 * message goes to the ordinary chat exactly as before: an alert is never lost because of a topic.
 */
export const adminTopicsEnabled = (env: NodeJS.ProcessEnv = process.env): boolean => env.ADMIN_TOPICS_ENABLED?.trim().toLowerCase() === 'true';

export type AdminTopic = 'MONEY' | 'ATTENTION' | 'SUPPORT';
// Telegram accepts only its own six icon colours.
const TOPICS: Record<AdminTopic, { name: string; icon_color: number }> = {
  MONEY: { name: '💳 Pul', icon_color: 9367192 },
  ATTENTION: { name: '🚨 Diqqat', icon_color: 16478047 },
  SUPPORT: { name: '🎫 Yordam', icon_color: 7322096 },
};
const settingKey = (chatId: string, topic: AdminTopic): string => `admin_topic:${chatId}:${topic}`;

/** After a refused creation (topic mode is off in BotFather) Telegram is not asked again for a while. */
const RETRY_MS = 10 * 60_000;
const refusedUntil = new Map<string, number>();
const creating = new Map<string, Promise<number | null>>();

type Send = (chatId: string, text: string, extra?: never) => Promise<unknown>;
export interface TopicBot { telegram: { sendMessage: Send; callApi?: unknown } }
type CallApi = (method: string, payload: object) => Promise<unknown>;

async function openTopic(bot: TopicBot, chatId: string, topic: AdminTopic): Promise<number | null> {
  const key = settingKey(chatId, topic);
  const saved = Number((await db.platformSetting.findUnique({ where: { key }, select: { value: true } }))?.value);
  if (Number.isSafeInteger(saved) && saved > 0) return saved;
  if ((refusedUntil.get(key) ?? 0) > Date.now() || typeof bot.telegram.callApi !== 'function') return null;
  try {
    const made = await (bot.telegram.callApi as CallApi).call(bot.telegram, 'createForumTopic', { chat_id: chatId, ...TOPICS[topic] }) as { message_thread_id?: number };
    if (!made.message_thread_id) throw new Error('no message_thread_id');
    const value = String(made.message_thread_id);
    await db.platformSetting.upsert({ where: { key }, create: { key, value, updatedBy: 'admin-topics' }, update: { value, updatedBy: 'admin-topics' } });
    return made.message_thread_id;
  } catch (err) {
    refusedUntil.set(key, Date.now() + RETRY_MS);
    console.error('[ADMIN TOPICS]', err instanceof Error ? err.message.slice(0, 160) : 'error');
    return null;
  }
}

/** One creation at a time per topic: two alerts arriving together must not make two topics. */
function threadOf(bot: TopicBot, chatId: string, topic: AdminTopic): Promise<number | null> {
  const key = settingKey(chatId, topic);
  const running = creating.get(key);
  if (running) return running;
  const job = openTopic(bot, chatId, topic).catch(() => null).finally(() => creating.delete(key));
  creating.set(key, job);
  return job;
}

/** The same bot for ADMINISTRATOR messages only: what is sent through it lands in the topic. Never use it for a customer's chat. */
export function withAdminTopic<B extends TopicBot>(bot: B, topic: AdminTopic): { telegram: { sendMessage: B['telegram']['sendMessage'] } } {
  const plain = (chatId: string, text: string, extra?: unknown) => bot.telegram.sendMessage(chatId, text, extra as never);
  const send = async (chatId: string, text: string, extra?: object) => {
    const thread = adminTopicsEnabled() ? await threadOf(bot, chatId, topic) : null;
    if (thread === null) return plain(chatId, text, extra);
    try { return await plain(chatId, text, { ...extra, message_thread_id: thread }); }
    catch (err) {
      if (!/thread|topic/i.test(err instanceof Error ? err.message : '')) throw err;
      // The administrator deleted the topic: forget it (the next alert makes a new one) and deliver this one to the ordinary chat.
      await db.platformSetting.deleteMany({ where: { key: settingKey(chatId, topic), value: String(thread) } }).catch(() => undefined);
      return plain(chatId, text, extra);
    }
  };
  return { telegram: { sendMessage: send as B['telegram']['sendMessage'] } };
}
