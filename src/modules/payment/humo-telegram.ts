import fs from 'node:fs/promises';
import type { PaymentEngineV3, MatchResult } from './engine.js';
import { isKnownHumoTitle, looksLikeHumoCredit, parseHumoMessage } from './humo.js';
import { isFreshIncoming } from './gmail-health.js';
import { humoHealth } from './humo-health.js';

/**
 * Reads the Humocard bot chat of one or more Telegram user accounts (MTProto, api_id/api_hash from my.telegram.org) and feeds every credit into the same
 * payment engine as the bank e-mail. It is a signal like the mail: the engine ends in MATCHED_UNVERIFIED (never an automatic confirmation here).
 *
 * Trust: a message counts only when it comes from the configured bot account (HUMO_TG_BOT, resolved to its numeric id at start, and it must be
 * a bot). Messages from anybody else, in any chat, are dropped before their text is even looked at, so a customer cannot fake a payment by
 * sending a lookalike message to the card owner. The session string is the login of that account: it lives in HUMO_TG_SESSION or in a 0600 file
 * (HUMO_TG_SESSION_FILE, default humo-session.txt), never in git.
 *
 * Speed: the live handler reacts to a new message at once; a short poll of the chat's recent history (HUMO_TG_POLL_SECONDS) is the safety net for a
 * dropped update and for messages that arrived while this process was down (HUMO_TG_LOOKBACK_SECONDS). Both paths are idempotent: the key
 * `<botId>:<messageId>` is the IncomingTransaction.sourceId.
 *
 * Several accounts: each Humo card is registered in the Humocard bot of the person who owns it, so every owner's account gets its own reader ("slot").
 * Slot '' is the original account (HUMO_TG_API_ID, HUMO_TG_SESSION_FILE); further accounts are HUMO_TG_API_ID_2 / _HASH_2 / _SESSION_FILE_2 (up to _4).
 * Telegram message ids count per account, so the idempotency key of a further slot carries the slot: `<botId>:<slot>:<messageId>`. The first
 * account keeps the old `<botId>:<messageId>`, so nothing already stored is read twice. One account failing never stops the others.
 *
 * The `telegram` (gramjs) package is imported only when this feature is switched on, so a server without it still starts.
 */
export type HumoAlert =
  | { type: 'DOWN'; failure: 'auth' | 'bot' | 'network' | 'config'; account?: string }
  | { type: 'RECOVERED'; account?: string }
  | { type: 'REVIEW'; reason: string; amountTiyin: bigint; cardLast4: string }
  /** A credit under a heading we have not seen before (the sign says credit, so it was accepted like any other); the admin is only told. */
  | { type: 'NOTICE'; title: string; amountTiyin: bigint; cardLast4: string; matched: boolean }
  /** A message with a plus sign that could not be read at all (unknown shape): nothing was credited; a person should look. */
  | { type: 'UNREADABLE' };
export type HumoHooks = {
  onAlert?: (alert: HumoAlert) => void | Promise<void>;
  /** A credit just matched an open payment: the host runs the automatic confirmation right away instead of waiting for its next sweep. */
  onMatched?: () => void | Promise<void>;
};

// The few gramjs members used here. Declared locally so this file type-checks without the package present.
type TgId = { toString(): string };
export type TgMessage = { id: number; date: number; message?: string; out?: boolean; senderId?: TgId };
type TgEntity = { id: TgId; bot?: boolean; username?: string };
type TgClient = {
  connect(): Promise<unknown>;
  checkAuthorization(): Promise<boolean>;
  getEntity(entity: string): Promise<TgEntity>;
  getMessages(entity: TgEntity, params: { limit: number }): Promise<TgMessage[]>;
  addEventHandler(callback: (event: { message: TgMessage }) => unknown, event: unknown): unknown;
  setLogLevel(level: string): void;
  disconnect(): Promise<unknown>;
};

/** '' = the original account; '2'..'4' = further accounts (HUMO_TG_*_2 ...). */
export type HumoSlot = '' | '2' | '3' | '4';
export const EXTRA_HUMO_SLOTS: HumoSlot[] = ['2', '3', '4'];
const sfx = (slot: HumoSlot): string => (slot ? `_${slot}` : '');
export const isHumoSlot = (v: string): v is HumoSlot => v === '' || (EXTRA_HUMO_SLOTS as string[]).includes(v);

/** The accounts to read: the original one, plus every further one whose HUMO_TG_API_ID_<n> is set. */
export function humoSlots(env: Record<string, string | undefined> = process.env): HumoSlot[] {
  return ['', ...EXTRA_HUMO_SLOTS.filter(n => (env[`HUMO_TG_API_ID_${n}`] ?? '').trim() !== '')];
}

export const humoSessionFile = (slot: HumoSlot = ''): string => process.env[`HUMO_TG_SESSION_FILE${sfx(slot)}`]?.trim() || (slot ? `humo-session-${slot}.txt` : 'humo-session.txt');

export async function readHumoSession(slot: HumoSlot = ''): Promise<string> {
  const inline = process.env[`HUMO_TG_SESSION${sfx(slot)}`]?.trim();
  if (inline) return inline;
  try { return (await fs.readFile(humoSessionFile(slot), 'utf8')).trim(); } catch { return ''; }
}

/** The key under which one message is stored: unique per account because message ids only count within one account's chat. */
export const humoMessageKey = (botId: string, slot: HumoSlot, messageId: number): string => (slot ? `${botId}:${slot}:${messageId}` : `${botId}:${messageId}`);

function positiveInt(name: string, fallback: number, minimum: number): number {
  const n = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(n) || n < minimum) throw new Error(`${name} ${minimum} dan kam bo‘lmasligi kerak`);
  return n;
}

export type HumoSettings = { apiId: number; apiHash: string; session: string; bot: string; pollSeconds: number; lookbackSeconds: number };

export async function humoSettings(slot: HumoSlot = ''): Promise<HumoSettings> {
  const apiId = Number(process.env[`HUMO_TG_API_ID${sfx(slot)}`]);
  const apiHash = process.env[`HUMO_TG_API_HASH${sfx(slot)}`]?.trim() ?? '';
  const bot = (process.env.HUMO_TG_BOT ?? '').trim().replace(/^@/, '');
  if (!Number.isSafeInteger(apiId) || apiId <= 0) throw new Error(`HUMO_TG_API_ID${sfx(slot)} (my.telegram.org dagi raqam) kerak.`);
  if (!/^[0-9a-f]{32}$/i.test(apiHash)) throw new Error(`HUMO_TG_API_HASH${sfx(slot)} (my.telegram.org dagi 32 belgili matn) kerak.`);
  if (!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(bot)) throw new Error('HUMO_TG_BOT: Humocard botning username‘i (masalan humocardbot) kerak.');
  const session = await readHumoSession(slot);
  if (!session) throw new Error(`Telegram session yo‘q: avval "npm run humo:login${slot ? ` -- ${slot}` : ''}" ni ishga tushiring.`);
  return { apiId, apiHash, session, bot, pollSeconds: positiveInt('HUMO_TG_POLL_SECONDS', 30, 5), lookbackSeconds: positiveInt('HUMO_TG_LOOKBACK_SECONDS', 1800, 120) };
}

/** Pure part of message handling (also what the tests drive): one message from the verified bot -> engine result, or null when not a credit. */
export async function ingestHumoMessage(
  engine: PaymentEngineV3, botId: string, message: TgMessage, nowMs = Date.now(), lookbackMs = 1_800_000, slot: HumoSlot = '',
): Promise<{ result: MatchResult; cardLast4: string; amountTiyin: bigint; title: string } | null> {
  // Authority check first, before the text is read: only the verified bot account, never our own outgoing messages.
  if (message.out || message.senderId?.toString() !== botId) return null;
  const messageMs = message.date * 1000;
  if (!Number.isFinite(messageMs) || nowMs - messageMs > lookbackMs) return null;
  const parsed = parseHumoMessage(message.message ?? '');
  if (!parsed) return null;
  // Owner decision 2026-11-04: the Humo chat of a partner's account also shows that person's own cards. Money on a card that is not registered in the
  // system is none of our business: dropped silently (nothing stored, no review row, no admin alert), like any non-credit message.
  if (!(await engine.isRegisteredCard(parsed.cardLast4))) return null;
  const result = await engine.ingestHumo(humoMessageKey(botId, slot, message.id), {
    cardLast4: parsed.cardLast4, amountTiyin: parsed.amountTiyin, occurredAt: parsed.occurredAt, minutePrecision: true,
    messageDate: new Date(messageMs), trustedSender: true,
  });
  return { result, cardLast4: parsed.cardLast4, amountTiyin: parsed.amountTiyin, title: parsed.title };
}

/** Pure: is this a message of the verified bot that looks like a credit but could not be read? (Same authority and freshness rules as ingestHumoMessage.) */
export function isUnreadableHumoCredit(botId: string, message: TgMessage, nowMs: number, lookbackMs: number): boolean {
  if (message.out || message.senderId?.toString() !== botId) return false;
  const messageMs = message.date * 1000;
  if (!Number.isFinite(messageMs) || nowMs - messageMs > lookbackMs) return false;
  const text = message.message ?? '';
  return looksLikeHumoCredit(text) && parseHumoMessage(text) === null;
}

/** Starts a reader for every configured account. One that cannot start is reported (admin alert + log) and the others keep running; only when none starts does this throw. */
export async function startHumoTelegram(engine: PaymentEngineV3, hooks: HumoHooks = {}): Promise<() => void> {
  const slots = humoSlots();
  const results = await Promise.allSettled(slots.map(slot => startHumoReader(engine, hooks, slot)));
  const stops: Array<() => void> = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') stops.push(r.value);
    else if (slots.length > 1) console.error(`[HUMO ERROR] hisob ${slots[i] || '1'} ishga tushmadi: ${r.reason instanceof Error ? r.reason.message.slice(0, 160) : 'error'}`);
  });
  if (!stops.length) throw (results[0] as PromiseRejectedResult).reason;
  return () => { for (const stop of stops) stop(); };
}

async function startHumoReader(engine: PaymentEngineV3, hooks: HumoHooks, slot: HumoSlot): Promise<() => void> {
  const account = slot || undefined;
  const health = humoHealth.reader(slot); // read by the /payments door (platform/settings.ts)
  const alert = async (a: HumoAlert): Promise<void> => {
    try { await hooks.onAlert?.(a.type === 'DOWN' || a.type === 'RECOVERED' ? { ...a, account } : a); } catch { /* an alert that cannot be delivered must never stop the reader */ }
  };
  let settings: HumoSettings;
  try { settings = await humoSettings(slot); }
  catch (err) { health.failed('config'); void alert({ type: 'DOWN', failure: 'config' }); throw err; }
  health.enable(settings.pollSeconds * 1000);

  // Variable specifier: the package is optional at install time and typed above.
  const pkg = 'telegram';
  const gram = await import(pkg) as { TelegramClient: new (session: unknown, apiId: number, apiHash: string, params: Record<string, unknown>) => TgClient };
  const sessions = await import(`${pkg}/sessions/index.js`) as { StringSession: new (s: string) => unknown };
  const events = await import(`${pkg}/events/index.js`) as { NewMessage: new (o: Record<string, unknown>) => unknown };
  const client = new gram.TelegramClient(new sessions.StringSession(settings.session), settings.apiId, settings.apiHash, { connectionRetries: 10, autoReconnect: true });
  client.setLogLevel('error');

  let down = false;
  let failures = 0;
  const failed = (failure: 'auth' | 'bot' | 'network'): void => {
    failures++;
    health.failed(failure === 'bot' ? 'config' : failure);
    if (failures >= 3 && !down) { down = true; void alert({ type: 'DOWN', failure }); }
  };
  const succeeded = (): void => {
    failures = 0;
    health.succeeded();
    if (down) { down = false; void alert({ type: 'RECOVERED' }); }
  };

  let botEntity: TgEntity;
  try {
    await client.connect();
    if (!(await client.checkAuthorization())) throw Object.assign(new Error('Telegram session yaroqsiz (akkauntdan chiqarilgan bo‘lishi mumkin).'), { failure: 'auth' });
    botEntity = await client.getEntity(settings.bot);
    if (!botEntity.bot) throw Object.assign(new Error(`@${settings.bot} bot emas: HUMO_TG_BOT ni tekshiring.`), { failure: 'bot' });
  } catch (err) {
    const failure = (err as { failure?: 'auth' | 'bot' }).failure ?? 'network';
    health.failed(failure === 'bot' ? 'config' : failure);
    void alert({ type: 'DOWN', failure });
    try { await client.disconnect(); } catch { /* already down */ }
    throw err;
  }
  const botId = botEntity.id.toString();
  const lookbackMs = settings.lookbackSeconds * 1000;

  // Unreadable credits are not stored anywhere, so the live handler and the poll would both see them again: tell the admin once per message.
  const toldUnreadable = new Set<number>();
  const handle = async (message: TgMessage): Promise<void> => {
    try {
      const r = await ingestHumoMessage(engine, botId, message, Date.now(), lookbackMs, slot);
      if (!r && !toldUnreadable.has(message.id) && isUnreadableHumoCredit(botId, message, Date.now(), lookbackMs)) {
        toldUnreadable.add(message.id);
        if (toldUnreadable.size > 500) toldUnreadable.delete(toldUnreadable.values().next().value as number);
        void alert({ type: 'UNREADABLE' });
      }
      // A different heading is fine (the sign decides): just let the admin know it was taken, once (a repeat of the same message is a DUPLICATE).
      if (r && r.result.status !== 'DUPLICATE' && !isKnownHumoTitle(r.title) && isFreshIncoming(message.date * 1000, Date.now())) {
        void alert({ type: 'NOTICE', title: r.title, amountTiyin: r.amountTiyin, cardLast4: r.cardLast4, matched: r.result.status === 'MATCHED_UNVERIFIED' });
      }
      if (r?.result.status === 'MATCHED_UNVERIFIED') { try { await hooks.onMatched?.(); } catch (err) { console.error(`[HUMO] onMatched: ${err instanceof Error ? err.message.slice(0, 120) : 'error'}`); } }
      if (r && r.result.status === 'REVIEW_REQUIRED' && isFreshIncoming(message.date * 1000, Date.now())) {
        void alert({ type: 'REVIEW', reason: r.result.reason ?? 'UNKNOWN', amountTiyin: r.amountTiyin, cardLast4: r.cardLast4 });
      }
    } catch (err) {
      console.error(`[HUMO ERROR] ${err instanceof Error ? err.message.slice(0, 200) : 'error'}`);
    }
  };

  // Live: every incoming message of this account passes through here; anything not from the verified bot is dropped unread (see ingestHumoMessage).
  client.addEventHandler(event => { void handle(event.message); }, new events.NewMessage({ incoming: true }));

  let stopped = false;
  let busy = false;
  const poll = async (): Promise<void> => {
    if (busy || stopped) return;
    busy = true;
    try {
      const recent = await client.getMessages(botEntity, { limit: 30 });
      const fresh = recent.filter(m => !m.out && Date.now() - m.date * 1000 <= lookbackMs);
      const seen = await engine.seenHumo(fresh.map(m => humoMessageKey(botId, slot, m.id)));
      for (const m of fresh.reverse()) if (!stopped && !seen.has(humoMessageKey(botId, slot, m.id))) await handle(m);
      succeeded();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[HUMO ERROR] ${message.slice(0, 200)}`);
      failed(/AUTH_KEY|SESSION_REVOKED|USER_DEACTIVATED/i.test(message) ? 'auth' : 'network');
    } finally { busy = false; }
  };
  const timer = setInterval(() => void poll(), settings.pollSeconds * 1000);
  void poll();
  console.log(`[HUMO TG ON${slot ? ` ${slot}` : ''}] @${settings.bot} | har ${settings.pollSeconds}s tekshiriladi | so‘nggi ${Math.round(settings.lookbackSeconds / 60)} daqiqa qayta ko‘riladi`);
  return () => {
    stopped = true;
    clearInterval(timer);
    void client.disconnect().catch(() => undefined);
    console.log(`[HUMO TG OFF${slot ? ` ${slot}` : ''}]`);
  };
}
