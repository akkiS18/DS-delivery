import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { supportAdminIds, supportAdminName } from '../support/service.js';

/**
 * DS Admin app, A4a: the support inbox. Reads are assembled here; every change calls the same guarded service the Telegram buttons call
 * (claimTicket / resolveTicket / reassignTicket / reopenTicket / addAdminReply), so the bot and the app are two doors on one set of rules.
 */
const RESOLVED_DAYS = 7;
const LIST_LIMIT = 200;
/** Unanswered messages are counted up to this many; an app customer cannot send more than 10 in a row anyway. */
const COUNT_LIMIT = 30;
export const HISTORY_PAGE = 10;
const PREVIEW = 140;

export interface TicketRow {
  id: string; number: number; status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  assignedAdminName: string | null; mine: boolean;
  orderCode: string; restaurantName: string; customerName: string | null;
  createdAt: string; lastAt: string; lastFrom: 'CUSTOMER' | 'ADMIN'; lastText: string;
  /** The customer wrote last (or only the opening message exists) and the ticket is not resolved: somebody owes an answer. */
  waiting: boolean;
  /** Customer messages since the last answer (the badge of the row); 0 unless [waiting]. */
  unanswered: number;
  /** We wrote last and the customer has opened the conversation in the app since. Never true for a customer who only uses the Telegram chat. */
  seen: boolean;
}

/** A general question (no order) keeps the same JSON shape for the admin app: these stand in for the order code and the restaurant. */
const NO_ORDER_CODE = "—";
const NO_ORDER_NAME = "Buyurtmasiz";

const rowSelect = {
  id: true, number: true, status: true, message: true, createdAt: true, resolvedAt: true, customerSeenAt: true,
  assignedAdminTelegramId: true, assignedAdminName: true,
  order: { select: { code: true, restaurant: { select: { name: true } } } },
  customer: { select: { displayName: true } },
  messages: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' as const }, take: COUNT_LIMIT, select: { senderType: true, text: true, createdAt: true } },
} as const;

type RowSource = {
  id: string; number: number; status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED'; message: string; createdAt: Date;
  assignedAdminTelegramId: string | null; assignedAdminName: string | null; customerSeenAt: Date | null;
  order: { code: string; restaurant: { name: string } } | null; customer: { displayName: string | null };
  messages: Array<{ senderType: string; text: string; createdAt: Date }>;
};

/** Pure: one inbox row. `messages` = the latest ones, newest first. */
export function toRow(t: RowSource, adminId: string): TicketRow {
  const last = t.messages[0];
  const lastFrom: 'CUSTOMER' | 'ADMIN' = last?.senderType === 'ADMIN' ? 'ADMIN' : 'CUSTOMER';
  const waiting = t.status !== 'RESOLVED' && lastFrom === 'CUSTOMER';
  const answeredAt = t.messages.findIndex(m => m.senderType === 'ADMIN');
  const opening = answeredAt < 0 && t.message !== '' ? 1 : 0; // the first message is a field of the ticket, not a row
  return {
    id: t.id, number: t.number, status: t.status, assignedAdminName: t.assignedAdminName,
    mine: t.status === 'IN_PROGRESS' && t.assignedAdminTelegramId === adminId,
    orderCode: t.order?.code ?? NO_ORDER_CODE, restaurantName: t.order?.restaurant.name ?? NO_ORDER_NAME, customerName: t.customer.displayName,
    createdAt: t.createdAt.toISOString(), lastAt: (last?.createdAt ?? t.createdAt).toISOString(),
    lastFrom, lastText: (last?.text ?? t.message).slice(0, PREVIEW),
    waiting,
    unanswered: waiting ? (answeredAt < 0 ? t.messages.length : answeredAt) + opening : 0,
    seen: last?.senderType === 'ADMIN' && t.customerSeenAt !== null && t.customerSeenAt >= last.createdAt,
  };
}

export async function listInbox(adminId: string): Promise<{ active: TicketRow[]; resolved: TicketRow[] }> {
  const since = new Date(Date.now() - RESOLVED_DAYS * 86_400_000);
  const [active, resolved] = await Promise.all([
    db.supportTicket.findMany({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } }, orderBy: { createdAt: 'desc' }, take: LIST_LIMIT, select: rowSelect }),
    db.supportTicket.findMany({ where: { status: 'RESOLVED', resolvedAt: { gte: since } }, orderBy: { resolvedAt: 'desc' }, take: 30, select: rowSelect }),
  ]);
  // Newest message on top, like a messenger (owner 2026-12-21).
  const rows = active.map(t => toRow(t, adminId)).sort((a, b) => b.lastAt.localeCompare(a.lastAt) || b.number - a.number);
  return { active: rows, resolved: resolved.map(t => toRow(t, adminId)) };
}

/** Unresolved conversations where the customer wrote last: the number on the app's chat icon. */
export async function countWaitingTickets(): Promise<number> {
  const rows = await db.supportTicket.findMany({
    where: { status: { in: ['OPEN', 'IN_PROGRESS'] } }, take: LIST_LIMIT, orderBy: { createdAt: 'desc' },
    select: { messages: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 1, select: { senderType: true } } },
  });
  return rows.filter(t => t.messages[0]?.senderType !== 'ADMIN').length;
}

/** "<resolvedAt ms>_<ticket id>": the last row the phone already has. The id settles rows resolved in the same millisecond, so none is skipped or repeated. */
export function parseHistoryCursor(raw: string | undefined): { at: Date; id: string } | null {
  const m = /^(\d{1,15})_([A-Za-z0-9_-]{1,40})$/.exec(raw ?? '');
  return m ? { at: new Date(Number(m[1])), id: m[2]! } : null;
}

/** What the search box may match: name, phone digits, order code, restaurant, ticket number and any text of the conversation. */
function matches(q: string): Prisma.SupportTicketWhereInput {
  const text = { contains: q.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
  const code = q.replace(/^#/, '');
  const digits = q.replace(/\D/g, '');
  const phoneLike = digits.length >= 4 && /^[\d\s()+-]+$/.test(q);
  return { OR: [
    { customer: { displayName: text } }, { message: text }, { messages: { some: { text, deletedAt: null } } },
    { order: { restaurant: { name: text } } }, { order: { code: { equals: code, mode: 'insensitive' } } },
    ...(phoneLike ? [{ customer: { phone: { contains: digits } } }] : []),
    ...(/^\d{1,9}$/.test(code) ? [{ number: Number(code) }] : []),
  ] };
}

/** Resolved conversations of all time, newest first, [HISTORY_PAGE] at a time. */
export async function listHistory(adminId: string, input: { cursor?: string | undefined; q?: string | undefined }): Promise<{ items: TicketRow[]; nextCursor: string | null }> {
  const after = parseHistoryCursor(input.cursor);
  const q = input.q?.trim() ?? '';
  const rows = await db.supportTicket.findMany({
    where: {
      status: 'RESOLVED', resolvedAt: { not: null },
      AND: [
        ...(after ? [{ OR: [{ resolvedAt: { lt: after.at } }, { resolvedAt: after.at, id: { lt: after.id } }] }] : []),
        ...(q ? [matches(q)] : []),
      ],
    },
    orderBy: [{ resolvedAt: 'desc' }, { id: 'desc' }], take: HISTORY_PAGE + 1, select: rowSelect,
  });
  const page = rows.slice(0, HISTORY_PAGE);
  const last = page.at(-1);
  return { items: page.map(t => toRow(t, adminId)), nextCursor: rows.length > HISTORY_PAGE && last ? `${last.resolvedAt!.getTime()}_${last.id}` : null };
}

export interface ThreadMessage { id: string; from: 'CUSTOMER' | 'ADMIN'; text: string; at: string; byName: string | null; failed: boolean; /** Taken back by an administrator: the customer no longer sees it. */ deleted: boolean }

export interface TicketThread {
  ticket: TicketRow & { resolvedAt: string | null };
  /** `items` = "2× Oş, 1× Çoy"; empty for a general question. */
  order: { code: string; status: string; totalSom: number; restaurantName: string; items: string };
  /** `earlierOrders` = orders delivered before this one (before now for a general question): this one is number earlierOrders + 1. */
  /** Who asks: an unfinished conversation can be taken over. */
  me: string;
  customer: { id: string; name: string | null; phone: string | null; viaApp: boolean; earlierOrders: number };
  /** When the customer last opened the conversation in the app; null = never, or the customer only uses the Telegram chat. */
  customerSeenAt: string | null;
  messages: ThreadMessage[];
  /** The other administrators a ticket can be handed to. */
  others: Array<{ telegramId: string; name: string }>;
}

/** The display name the other administrators see: SUPPORT_ADMIN_n_NAME, else the last name this administrator claimed a ticket under, else "Admin <id>". */
export async function adminDisplayName(telegramId: string): Promise<string> {
  const configured = supportAdminName(telegramId);
  if (configured) return configured;
  const t = await db.supportTicket.findFirst({
    where: { assignedAdminTelegramId: telegramId, assignedAdminName: { not: null } },
    orderBy: { claimedAt: 'desc' }, select: { assignedAdminName: true },
  });
  return t?.assignedAdminName?.trim() || `Admin ${telegramId}`;
}

export async function ticketThread(adminId: string, ticketId: string): Promise<TicketThread | null> {
  const t = await db.supportTicket.findUnique({
    where: { id: ticketId },
    select: {
      ...rowSelect, resolvedAt: true,
      customerId: true,
      order: { select: { code: true, status: true, totalSom: true, createdAt: true, restaurant: { select: { name: true } },
        items: { where: { supersededAt: null }, orderBy: { id: 'asc' }, select: { name: true, quantity: true } } } },
      customer: { select: { displayName: true, phone: true, telegramUserId: true } },
      messages: { orderBy: { createdAt: 'asc' }, take: 300, select: { id: true, senderType: true, senderName: true, text: true, createdAt: true, failedAt: true, deletedAt: true } },
    },
  });
  if (!t) return null;
  const row = toRow({ ...t, messages: t.messages.filter(m => !m.deletedAt).reverse() }, adminId);
  const [others, earlierOrders] = await Promise.all([
    Promise.all(supportAdminIds().filter(id => id !== adminId).map(async id => ({ telegramId: id, name: await adminDisplayName(id) }))),
    db.order.count({ where: { customerId: t.customerId, createdViaBot: true, paymentIsTest: false, isDemo: false, status: { in: ['COMPLETED', 'DELIVERY_ASSUMED'] },
      ...(t.order ? { createdAt: { lt: t.order.createdAt } } : {}) } }),
  ]);
  return {
    ticket: { ...row, resolvedAt: t.resolvedAt?.toISOString() ?? null },
    order: t.order ? { code: t.order.code, status: t.order.status, totalSom: t.order.totalSom, restaurantName: t.order.restaurant.name, items: t.order.items.map(i => `${i.quantity}× ${i.name}`).join(', ') }
      : { code: NO_ORDER_CODE, status: "", totalSom: 0, restaurantName: NO_ORDER_NAME, items: '' },
    me: adminId,
    customer: { id: t.customerId, name: t.customer.displayName, phone: t.customer.phone, viaApp: t.customer.telegramUserId === null, earlierOrders },
    customerSeenAt: t.customerSeenAt?.toISOString() ?? null,
    messages: [
      ...(t.message ? [{ id: `first-${t.id}`, from: 'CUSTOMER' as const, text: t.message, at: t.createdAt.toISOString(), byName: null, failed: false, deleted: false }] : []), // empty = an administrator wrote first
      ...t.messages.map(m => ({
        id: m.id, from: (m.senderType === 'ADMIN' ? 'ADMIN' : 'CUSTOMER') as 'ADMIN' | 'CUSTOMER', text: m.text, at: m.createdAt.toISOString(),
        byName: m.senderType === 'ADMIN' ? m.senderName : null, failed: m.failedAt !== null, deleted: m.deletedAt !== null,
      })),
    ],
    others,
  };
}

/**
 * Edits the administrators' Telegram copies of a ticket and sends what is pending (admin cards, "resolved" notices, conversation messages).
 * The HTTP app is built before the bot, so server.ts registers the real function once polling is up; without one nothing happens and the
 * normal 5-second support worker catches up anyway. Best effort: a failed refresh never fails or undoes the change.
 */
export type SupportSync = (ticketId: string) => Promise<void>;
let sync: SupportSync | null = null;
export function setSupportSync(fn: SupportSync | null): void { sync = fn; }
export async function syncSupport(ticketId: string): Promise<void> {
  if (!sync) return;
  try { await sync(ticketId); } catch { /* best effort */ }
}
