import { toCsv } from './csv';
import { clock, dayKey, dayName, nearDay, phoneShort, som, stamp } from './format';

/** "Pul": what the server tells about money and what stands where (the same rules as MoneyModel.kt on the phone). The program never moves money, it only writes down what was done. */
export interface Paid { amountSom: number; at: string; /** Absent on an older server. */ byName?: string | null }
export interface PayoutRow {
  restaurantId: string; name: string; orders: number; collectedSom: number; commissionSom: number; refundsSom: number; payableSom: number; withOpenTicket: number;
  paid: Paid | null; phone: string | null; cardsLast4: string[]; payoutCard: string | null;
}
export interface Payouts { days: Array<{ date: string; restaurants: PayoutRow[] }>; inProgress: Array<{ restaurantId: string; name: string; orders: number; amountSom: number }> }
export interface PayoutDay {
  date: string; restaurantId: string; name: string; collectedSom: number; commissionSom: number; refundsSom: number; payableSom: number; paid: Paid | null;
  phone: string | null; cardsLast4: string[]; payoutCard: string | null;
  orders: Array<{ code: string; at: string; collectedSom: number; commissionSom: number; openTicket: boolean }>;
  refunds: Array<{ number: number; orderCode: string; at: string; amountSom: number; status: string }>;
}
export interface Candidate { orderId: string; orderCode: string; restaurantName: string; createdAt: string; items: string; address: string; laterOrderCode: string | null }
export interface Review { id: string; cardLast4: string; amountSom: number; occurredAt: string; reason: string | null; reasonText: string; source: string; restaurantName: string | null; candidates: Candidate[] }
export interface Stale { orderCode: string | null; restaurantName: string; restaurantPhone: string | null; amountSom: number; matchedAt: string }
export interface MoneyAnswer { reviews: Review[]; stale: Stale[]; actions: Array<{ action: string; label: string }> }
export interface Refund {
  id: string; number: number; orderCode: string; restaurantName: string; status: string; kind: string; reason: string | null; paidSom: number; approvedSom: number | null;
  requestedAt: string; lastAt: string; canConfirm: boolean; byPlatform: boolean; canSend: boolean; restaurantPhone: string | null; customerName: string | null; customerPhone: string | null;
  decidedAt: string | null; sentAt: string | null; confirmedAt: string | null;
}
export interface RefundFull extends Refund { rejectReason: string | null; confirmNote: string | null; confirmedByType: string | null; openTicketId: string | null; events: Array<{ at: string; actor: string; action: string }> }
export interface Refunds { open: Refund[]; recent: Refund[] }
interface Sum { count: number; amountSom: number }
export interface Statement { restaurantId: string; name: string; phone: string | null; due: Sum; held: Sum; current: Sum }
export interface CardRow { id: string; last4: string; status: 'PENDING' | 'ACTIVE' | 'DISABLED' | 'REJECTED'; restaurant: string; platform: boolean; restaurantPhone: string | null }
export interface CardFull { id: string; last4: string; status: string; holderName: string | null; createdAt: string; number: string | null; restaurant: { name: string; phone: string | null } | null }
export interface Pool {
  capSom: number; days: number; restaurants: Array<{ slug: string; name: string; collectsToPlatform: boolean }>;
  cards: Array<{ id: string; last4: string; status: CardRow['status']; holderName: string | null; turnoverSom: number; percent: number | null; level: 'OK' | 'MID' | 'HIGH' }>;
}
export interface CourierMoney {
  couriers: Array<{ id: string; name: string; phone: string; isActive: boolean; balance: { balanceSom?: number; earnedTodaySom: number; cardEarningDueSom: number; cashFoodHeldSom: number; dsShareDebtSom: number } }>;
  taxiFallbacks: Array<{ id: string; orderCode: string; restaurantName: string; customerPaidFeeSom: number; actualTaxiSom: number | null; dsLossSom: number | null; createdAt: string }>;
}
export interface AccountLine { id: string; at: string; orderCode: string | null; kind: string; amountSom: number; cardSom: number; dsShareSom: number }

/** How far back unpaid days are looked for: the server's own limit. */
export const PAYOUT_DAYS = 31;
export type MoneyTab = 'queue' | 'history' | 'refunds' | 'commission' | 'cards' | 'couriers';

export type Task = { key: string; group: 'FIRST' | 'PAY' | 'GET'; title: string; hint: string; som: number } & (
  | { kind: 'STALE'; stale: Stale } | { kind: 'REFUND'; refund: Refund } | { kind: 'REVIEW'; review: Review } | { kind: 'CHANGED' | 'PAY'; date: string; row: PayoutRow } | { kind: 'GET'; statement: Statement });
export interface Answers { money: MoneyAnswer | null; payouts: Payouts | null; refunds: Refunds | null; commission: { statements: Statement[] } | null }

export const refundSom = (r: Pick<Refund, 'approvedSom' | 'paidSom'>): number => r.approvedSom ?? r.paidSom;
/** "bugun (tugamagan)" - its sum can still grow; "keça", "29-dekabr". */
export const dayShort = (key: string, today = dayKey()): string => (key === today ? 'Bugun (tugamagan)' : nearDay(key, today) || dayName(key, today));

/** What waits for the administrator, in the order it is done: money that is in the wrong place, then what he sends (the longest waiting day first), then what is owed to him. */
export function tasksOf(a: Answers): Task[] {
  const days = (a.payouts?.days ?? []).flatMap(d => d.restaurants.map(row => ({ date: d.date, row })));
  return [
    ...[...(a.money?.stale ?? [])].sort((x, y) => x.matchedAt.localeCompare(y.matchedAt)).map((s): Task => ({ key: `stale:${s.orderCode}:${s.matchedAt}`, kind: 'STALE', group: 'FIRST', title: s.restaurantName, hint: `${s.orderCode ?? ''} tölangan, tasdiq yöq`, som: s.amountSom, stale: s })),
    ...(a.refunds?.open ?? []).filter(r => r.canSend).sort((x, y) => Number(y.status === 'DISPUTED') - Number(x.status === 'DISPUTED') || x.requestedAt.localeCompare(y.requestedAt))
      .map((r): Task => ({ key: `refund:${r.id}`, kind: 'REFUND', group: 'FIRST', title: `${r.customerName ?? 'Mijoz'}: qaytariş`, hint: r.status === 'DISPUTED' ? `${r.orderCode}, pul kelmadi dedi` : `${r.orderCode}, ${r.restaurantName}`, som: refundSom(r), refund: r })),
    ...(a.money?.reviews ?? []).map((r): Task => ({ key: `review:${r.id}`, kind: 'REVIEW', group: 'FIRST', title: 'Mos kelmagan pul', hint: `***${r.cardLast4}, ${stamp(r.occurredAt)}`, som: r.amountSom, review: r })),
    ...days.filter(d => d.row.paid && d.row.paid.amountSom !== d.row.payableSom).map((d): Task => ({ key: `day:${d.date}:${d.row.restaurantId}`, kind: 'CHANGED', group: 'FIRST', title: d.row.name, hint: `${dayShort(d.date)}, summa özgardi`, som: d.row.payableSom, ...d })),
    ...days.filter(d => !d.row.paid && d.row.payableSom > 0).sort((x, y) => x.date.localeCompare(y.date) || x.row.name.localeCompare(y.row.name))
      .map((d): Task => ({ key: `day:${d.date}:${d.row.restaurantId}`, kind: 'PAY', group: 'PAY', title: d.row.name, hint: `${dayShort(d.date)}, ${d.row.orders} ta`, som: d.row.payableSom, ...d })),
    ...(a.commission?.statements ?? []).filter(x => x.due.count > 0 && x.due.amountSom > 0).sort((x, y) => y.due.amountSom - x.due.amountSom)
      .map((x): Task => ({ key: `get:${x.restaurantId}`, kind: 'GET', group: 'GET', title: x.name, hint: `komissiya, ${x.due.count} ta buyurtma`, som: x.due.amountSom, statement: x })),
  ];
}
/** The task that is on the screen after [key] is done: the one below it, else the last one that is left. */
export function nextTask(list: Task[], key: string): string | null {
  const i = list.findIndex(t => t.key === key), rest = list.filter(t => t.key !== key);
  return rest[Math.min(Math.max(i, 0), rest.length - 1)]?.key ?? null;
}

/** Where a problem of the "Boşqa işlar" list or a notice is solved; null = it is not about money. */
export function moneyTarget(problemKey: string): { tab: MoneyTab; key: string | null } | null {
  const i = problemKey.indexOf(':'), kind = problemKey.slice(0, i), id = problemKey.slice(i + 1);
  if (kind === 'MONEY_REVIEW') return { tab: 'queue', key: `review:${id}` };
  if (kind === 'REFUND_DISPUTED' || kind === 'REFUND_POOL_DUE') return { tab: 'queue', key: `refund:${id}` };
  return kind === 'CARD_PENDING' || kind === 'CARD_TURN_MID' || kind === 'CARD_TURN_HIGH' ? { tab: 'cards', key: null } : null;
}

export const paidDifference = (paid: number, payable: number): string => (paid > payable ? `${som(paid - payable)} ortiqça ketgan` : `${som(payable - paid)} kam ketgan`);
export type PaidState = 'WAITING' | 'PAID' | 'CHANGED' | 'NONE';
export const paidState = (r: Pick<PayoutRow, 'paid' | 'payableSom'>): PaidState => (!r.paid ? (r.payableSom > 0 ? 'WAITING' : 'NONE') : r.paid.amountSom === r.payableSom ? 'PAID' : 'CHANGED');
export const PAID_TEXT: Record<PaidState, string> = { WAITING: 'Kutyapti', PAID: 'Ötkazildi', CHANGED: 'Summa özgargan', NONE: 'Ötkazma yöq' };

/** "9860 1234 5678 9012", as on the card itself. */
export const groupCard = (n: string): string => n.replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1\u00a0');
export const digits = (t: string, max: number): string => t.replace(/\D/g, '').slice(0, max);
/** The number on the bank's receipt: 4-64 characters with a digit (the server checks the same). */
export const referenceOk = (t: string): boolean => t.trim().length >= 4 && t.trim().length <= 64 && /\d/.test(t);
export const noteOk = (t: string): boolean => t.trim().length >= 10 && t.trim().length <= 300;
export type Way = 'CARD' | 'CASH';
/** The server keeps a note with every commission payment; it is written from the choice, so nothing has to be typed. */
export const settleNote = (way: Way, now = Date.now()): string => `${way === 'CARD' ? 'Kartaga keldi' : 'Naqd berdi'}, ${dayName(dayKey(now), dayKey(now))} ${clock(new Date(now).toISOString())}`;
export const REVIEW_TEXT: Record<string, string> = { ORDER_RESOLVED: 'Buyurtma uçun, özim hal qildim', REFUNDED: 'Yuborgan odamga qaytardim', NOT_OURS: 'Bizniki emas', OTHER: 'Boşqa' };
export const REFUND_TEXT: Record<string, string> = { REQUESTED: 'restoran javobi', APPROVED: 'siz yuborasiz', SENT: 'mijoz tasdiği', DISPUTED: 'pul kelmadi dedi', CONFIRMED: 'pul keldi', REJECTED: 'rad etildi' };
const ACTION: Record<string, string> = { REQUESTED: 'Qaytariş söraldi', APPROVED: 'Rozilik berildi', REJECTED: 'Rad etildi', SENT: 'Pul yuborildi', DISPUTED: 'Pul kelmadi dedi', CONFIRMED: 'Pul kelgani tasdiqlandi' };
const ACTOR: Record<string, string> = { CUSTOMER: 'mijoz', RESTAURANT: 'restoran', STAFF: 'restoran', ADMIN: 'administrator', SYSTEM: 'tizim' };
export const eventText = (e: { actor: string; action: string }): [string, string] => [ACTION[e.action] ?? e.action, ACTOR[e.actor] ?? e.actor.toLowerCase()];

/** The one account of a courier (owner decision 2026-12-30): below zero he owes DS. An older server tells it in three parts. */
export const accountOf = (b: CourierMoney['couriers'][number]['balance']): number => b.balanceSom ?? b.cardEarningDueSom - b.cashFoodHeldSom - b.dsShareDebtSom;
export const MOVE_MAX = 10_000_000;
export const moveOk = (amount: number, topUp: boolean, balance: number): boolean => amount >= 1 && amount <= (topUp ? MOVE_MAX : Math.min(balance, MOVE_MAX));
export function lineText(l: AccountLine): [string, string] {
  const order = l.orderCode ? ` ${l.orderCode}` : '';
  if (l.kind === 'TOPUP') return ['Hisob töldirildi', ''];
  if (l.kind === 'WITHDRAW') return ['Pul berildi', ''];
  if (l.kind === 'LOST') return [`Yöqolgan buyurtma${order}`, ''];
  if (l.kind === 'NO_SHOW') return [`Mijoz çiqmadi${order}`, `DS töladi ${som(l.cardSom)}, uluşi ${som(l.dsShareSom)}`];
  return [`Buyurtma${order}`, `${l.cardSom > 0 ? `kartadan ${som(l.cardSom)}` : 'naqd olgan'}, DS uluşi ${som(l.dsShareSom)}`];
}

/* Files for Excel. A card is written by its last four digits only: a table is easily sent on to somebody else. */
type DayRow = { date: string; row: PayoutRow };
export const payoutsCsv = (rows: DayRow[]): string => toCsv([
  ['Kun', 'Restoran', 'Buyurtma', 'Mijozlar töladi', 'DS uluşi', 'Qaytariş', 'Restoranga', 'Holat', 'Ötkazilgan summa', 'Qaçon', 'Kim ötkazdi', 'Karta'],
  ...rows.map(({ date, row: r }) => [date, r.name, r.orders, r.collectedSom, r.commissionSom, r.refundsSom, r.payableSom, PAID_TEXT[paidState(r)], r.paid?.amountSom ?? null, r.paid ? `${dayKey(Date.parse(r.paid.at))} ${clock(r.paid.at)}` : null, r.paid?.byName ?? null, r.payoutCard ? `***${r.payoutCard.slice(-4)}` : null]),
]);
export const refundsCsv = (rows: Refund[]): string => toCsv([
  ['Raqam', 'Buyurtma', 'Restoran', 'Mijoz', 'Telefon', 'Summa', 'Holat', 'Sabab', 'Söralgan kun', 'Yuborilgan kun'],
  ...rows.map(r => [r.number, r.orderCode, r.restaurantName, r.customerName, r.customerPhone ? phoneShort(r.customerPhone) : null, refundSom(r), REFUND_TEXT[r.status] ?? r.status, r.reason, dayKey(Date.parse(r.requestedAt)), r.sentAt ? dayKey(Date.parse(r.sentAt)) : null]),
]);
export const commissionCsv = (rows: Statement[]): string => toCsv([['Restoran', 'Buyurtma', 'Qarzi', 'Şu hafta', 'Uşlab turilgan'], ...rows.map(x => [x.name, x.due.count, x.due.amountSom, x.current.amountSom, x.held.amountSom])]);
export const couriersCsv = (rows: CourierMoney['couriers']): string => toCsv([['Kuryer', 'Telefon', 'Hisobida', 'Bugun topgani'], ...rows.map(c => [c.name, phoneShort(c.phone), accountOf(c.balance), c.balance.earnedTodaySom])]);
