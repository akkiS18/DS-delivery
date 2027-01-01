import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../app.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { hashToken } from '../modules/admin-auth/service.js';
import { adminDisplayName } from '../modules/admin-support/service.js';
import { accrueCommissionTx } from '../modules/commission/ledger.js';
import { commissionStatements, settleRestaurant } from '../modules/commission/settlement.js';
import { dateKey, dayStart, payoutDayDetail, payoutReport } from '../modules/admin-payouts/service.js';
import { financeCommissions, financeOrders, financeSummary, payoutSummary } from '../modules/restaurant-finance/service.js';

// DS Admin A5a (daily payout report). Needs a *_test database (the repo's DB guard). Orders are built directly (no Telegram, no money).
// Every row it makes is removed again; the audit table is append-only (rows stay under a unique actor id).
delete process.env.COMMISSION_FLAT_SOM;
const db = new PrismaClient();
const app = buildApp(new PaymentEngineV3(db, defaultOptions, () => {}));
const tag = randomUUID().slice(0, 8);
const adminId = `9${randomInt(100_000_000, 999_999_999)}${randomInt(100, 999)}`;
const token = randomBytes(32).toString('base64url');
const auth = { authorization: `Bearer ${token}` };
const api = (url: string, headers: Record<string, string> = auth) => app.inject({ method: 'GET', url: `/api/v1/admin${url}`, headers });
const post = (url: string, payload: unknown, headers: Record<string, string> = auth) => app.inject({ method: 'POST', url: `/api/v1/admin${url}`, headers, payload: payload as object });

const saved = { ...process.env };
const ids = { pool: '', own: '', customer: '', platformCard: '', ownCard: '' };
const transactions: string[] = [];
const NOW = new Date();
const YESTERDAY = new Date(dayStart(dateKey(NOW)).getTime() - 12 * 3600_000); // noon-ish yesterday, Tashkent
const last4 = () => String(randomInt(1000, 9999));

/** A delivered order paid by card (on `cardId`) or by cash, with its commission accrued. */
async function delivered(restaurantId: string, opts: { cardId?: string; som: number; at: Date; cash?: boolean; status?: string; waySom?: number }) {
  const paidSom = opts.som + (opts.waySom ?? 0); // the way on the card with the food
  const tx = opts.cash ? null : await db.incomingTransaction.create({
    data: { sourceId: `po-${randomUUID()}`, source: 'test', cardLast4: '0000', amountTiyin: BigInt(paidSom) * 100n, occurredAt: new Date() },
  });
  if (tx) transactions.push(tx.id);
  const order = await db.order.create({ data: {
    restaurantId, customerId: ids.customer, addressText: 'x', totalSom: opts.som, taxiFareSom: opts.waySom ?? null, fareOnCardSom: opts.waySom ?? null, createdViaBot: true, status: 'PAYMENT_CONFIRMED', paymentIsTest: false,
    payment: { create: {
      restaurantId, amountTiyin: BigInt(paidSom) * 100n, isTest: false,
      ...(opts.cash ? { method: 'CASH', status: 'CASH_ACCEPTED' } : { status: opts.status ?? 'CONFIRMED_MANUAL', cardId: opts.cardId, matchedTransactionId: tx!.id }),
    } },
  } });
  await db.$transaction(async t => {
    await t.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`;
    await t.order.update({ where: { id: order.id }, data: { status: 'COMPLETED' } });
    await t.orderEvent.create({ data: { orderId: order.id, actorTelegramId: 'test', actorType: 'SYSTEM', action: 'TEST_DELIVERY', fromStatus: 'PAYMENT_CONFIRMED', toStatus: 'COMPLETED', createdAt: opts.at } });
    const r = await accrueCommissionTx(t, order.id, { id: 'system', type: 'SYSTEM' });
    assert.equal(r.result, 'ACCRUED');
  });
  return order;
}

async function sentRefund(orderId: string, som: number, sentAt: Date) {
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { payment: true } });
  return db.refundRequest.create({ data: {
    orderId, paymentId: order.payment!.id, kind: 'CUSTOMER_CANCEL', status: 'SENT', reasonCode: 'CHANGED_MIND', paidAmountTiyin: BigInt(som) * 100n, approvedAmountTiyin: BigInt(som) * 100n,
    orderStatusBefore: 'COMPLETED', paymentStatusAtRequest: 'CONFIRMED_MANUAL', requestedBy: 'test', requestedByType: 'CUSTOMER',
    sentBy: 'staff', sentAt, bankReference: 'TEST-REF-1234',
  } });
}

before(async () => {
  await db.$connect();
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  process.env.ADMIN_APP_ENABLED = 'true';
  process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = adminId;
  delete process.env.SUPPORT_ADMIN_2_TELEGRAM_ID;
  await db.adminSession.create({ data: { tokenHash: hashToken(token), telegramUserId: adminId, expiresAt: new Date(Date.now() + 3_600_000) } });
  ids.pool = (await db.restaurant.create({ data: { slug: `po-pool-${tag}`, name: `Pool ${tag}`, collectsToPlatform: true } })).id;
  ids.own = (await db.restaurant.create({ data: { slug: `po-own-${tag}`, name: `Own ${tag}` } })).id;
  ids.customer = (await db.customer.create({ data: { telegramUserId: String(randomInt(900000000001, 990000000000)) } })).id;
  ids.platformCard = (await db.card.create({ data: { restaurantId: null, last4: last4(), holderName: 'TEST' } })).id;
  ids.ownCard = (await db.card.create({ data: { restaurantId: ids.own, last4: last4(), holderName: 'TEST' } })).id;
});

after(async () => {
  const rids = [ids.pool, ids.own];
  const orders = (await db.order.findMany({ where: { restaurantId: { in: rids } }, select: { id: true } })).map(o => o.id);
  await db.$transaction(async tx => { // the ledger is append-only; this switch exists for exactly this cleanup
    await tx.$executeRaw`SELECT set_config('ds.ledger_cleanup', 'on', true)`;
    await tx.commissionSettlementEntry.deleteMany({ where: { settlement: { restaurantId: { in: rids } } } });
    await tx.commissionSettlement.deleteMany({ where: { restaurantId: { in: rids } } });
    await tx.commissionEvent.deleteMany({ where: { entry: { restaurantId: { in: rids } } } });
    await tx.commissionEntry.deleteMany({ where: { restaurantId: { in: rids } } });
  });
  await db.payoutMark.deleteMany({ where: { restaurantId: { in: rids } } });
  await db.refundRequest.deleteMany({ where: { orderId: { in: orders } } });
  await db.supportTicket.deleteMany({ where: { orderId: { in: orders } } });
  await db.payment.deleteMany({ where: { orderId: { in: orders } } });
  await db.incomingTransaction.deleteMany({ where: { id: { in: transactions } } });
  await db.order.deleteMany({ where: { id: { in: orders } } });
  await db.card.deleteMany({ where: { id: { in: [ids.platformCard, ids.ownCard] } } });
  await db.customer.deleteMany({ where: { id: ids.customer } });
  await db.restaurant.deleteMany({ where: { id: { in: rids } } });
  await db.adminSession.deleteMany({ where: { telegramUserId: adminId } });
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
  await app.close();
  await db.$disconnect();
});

test('payout routes need an admin session and the switch; bad parameters are refused', async () => {
  for (const u of ['/payouts', `/payouts/${dateKey(NOW)}/x`]) {
    assert.equal((await api(u, {})).statusCode, 401, u);
    assert.equal((await api(u, { authorization: `Bearer ${'x'.repeat(43)}` })).statusCode, 401, u);
  }
  assert.equal((await api('/payouts?days=0')).statusCode, 400);
  assert.equal((await api('/payouts?days=99')).statusCode, 400);
  assert.equal((await api(`/payouts/2026-13-45/${ids.pool}`)).statusCode, 400);
  assert.equal((await api(`/payouts/2026-02-30/${ids.pool}`)).statusCode, 400);
  process.env.ADMIN_APP_ENABLED = 'false';
  try { assert.equal((await api('/payouts')).statusCode, 404); } finally { process.env.ADMIN_APP_ENABLED = 'true'; }
});

test('the report: delivered pool orders minus commission minus sent refunds, per Tashkent day; other money is not in it', async () => {
  const a = await delivered(ids.pool, { cardId: ids.platformCard, som: 40_000, at: NOW });
  const b = await delivered(ids.pool, { cardId: ids.platformCard, som: 30_000, at: NOW });
  await db.supportTicket.create({ data: { orderId: b.id, customerId: ids.customer, message: 'muammo' } });
  await delivered(ids.pool, { cardId: ids.platformCard, som: 20_000, at: YESTERDAY });
  // not pool money: the restaurant's own card, cash
  await delivered(ids.own, { cardId: ids.ownCard, som: 50_000, at: NOW });
  await delivered(ids.pool, { som: 60_000, at: NOW, cash: true });
  // paid and cooking, not delivered: shown as "in progress", not payable
  const cooking = await db.incomingTransaction.create({ data: { sourceId: `po-${randomUUID()}`, source: 'test', cardLast4: '0000', amountTiyin: 2_500_000n, occurredAt: new Date() } });
  transactions.push(cooking.id);
  await db.order.create({ data: {
    restaurantId: ids.pool, customerId: ids.customer, addressText: 'x', totalSom: 25_000, createdViaBot: true, status: 'PREPARING', paymentIsTest: false,
    payment: { create: { restaurantId: ids.pool, amountTiyin: 2_500_000n, status: 'CONFIRMED_MANUAL', isTest: false, cardId: ids.platformCard, matchedTransactionId: cooking.id } },
  } });
  // the restaurant refunded part of order A today; a refund of a cancelled order is not the restaurant's cost
  await sentRefund(a.id, 10_000, NOW);

  const report = (await api('/payouts?days=3')).json() as {
    days: Array<{ date: string; totalPayableSom: number; restaurants: Array<{ restaurantId: string; orders: number; collectedSom: number; commissionSom: number; refundsSom: number; payableSom: number; withOpenTicket: number }> }>;
    inProgress: Array<{ restaurantId: string; orders: number; amountSom: number }>;
  };
  assert.equal(report.days.length, 3);
  assert.equal(report.days[0]!.date, dateKey(NOW));
  const today = report.days[0]!.restaurants.find(r => r.restaurantId === ids.pool)!;
  assert.deepEqual({ ...today, restaurantId: undefined, name: undefined }, {
    restaurantId: undefined, name: undefined, orders: 2, collectedSom: 70_000, commissionSom: 10_000, refundsSom: 10_000, payableSom: 50_000, withOpenTicket: 1, paid: null, phone: null, cardsLast4: [], payoutCard: null,
  });
  assert.ok(!report.days[0]!.restaurants.some(r => r.restaurantId === ids.own), 'a restaurant that holds its own money is not in the payout');
  const yesterday = report.days[1]!.restaurants.find(r => r.restaurantId === ids.pool)!;
  assert.equal(yesterday.orders, 1);
  assert.equal(yesterday.payableSom, 15_000);
  assert.deepEqual(report.inProgress.find(p => p.restaurantId === ids.pool), { restaurantId: ids.pool, name: `Pool ${tag}`, orders: 1, amountSom: 25_000 });
  assert.ok(report.days[0]!.totalPayableSom >= 50_000);
});

test('the restaurant app sees what the platform owes it (same numbers as the report); a restaurant on its own card owes nothing', async () => {
  const from = dayStart(dateKey(NOW));
  const to = new Date(from.getTime() + 86_400_000);
  const p = await payoutSummary(ids.pool, from, to, NOW);
  assert.equal(p.collectsToPlatform, true);
  assert.equal(p.shown, true);
  assert.deepEqual(p.period, { orders: 2, collectedSom: 70_000, commissionSom: 10_000, refundsSom: 10_000, payableSom: 50_000 });
  assert.equal(p.paidInPeriodSom, 0);
  // today 50 000 + yesterday 15 000, nothing marked as transferred yet
  assert.deepEqual(p.unpaid, { days: 2, payableSom: 65_000, oldestDay: dateKey(YESTERDAY), windowDays: 31 });
  assert.deepEqual(p.inProgress, { orders: 1, amountSom: 25_000 });
  // a period that holds only yesterday leaves today out of the period figures, but the unpaid balance stays whole
  const y = await payoutSummary(ids.pool, new Date(from.getTime() - 86_400_000), from, NOW);
  assert.deepEqual(y.period, { orders: 1, collectedSom: 20_000, commissionSom: 5_000, refundsSom: 0, payableSom: 15_000 });
  assert.equal(y.unpaid.payableSom, 65_000);
  // own card + cash only: nothing to show, nothing owed
  const own = await payoutSummary(ids.own, from, to, NOW);
  assert.equal(own.collectsToPlatform, false);
  assert.equal(own.shown, false);
  assert.equal(own.unpaid.payableSom, 0);
  assert.equal(own.period.payableSom, 0);
  // it is part of the finance summary the app loads, scoped to the session's restaurant
  const s = await financeSummary(ids.pool, {});
  assert.equal(s.payout.unpaid.payableSom, 65_000);
  // "received" no longer includes money that sits on the platform's cards: 40 + 30 + 20 + 25 thousand are the platform's, nothing is the restaurant's own
  assert.deepEqual(s.payments.verifiedReceived, { count: 0, som: 0 });
  assert.deepEqual(s.payments.verifiedOnPlatformCard, { count: 4, som: 115_000 });
  // a restaurant on its own card keeps its money as "received"
  const so = await financeSummary(ids.own, {});
  assert.deepEqual(so.payments.verifiedReceived, { count: 1, som: 50_000 });
  assert.deepEqual(so.payments.verifiedOnPlatformCard, { count: 0, som: 0 });
});

test('detail lists the orders and refunds behind a restaurant day; an empty day is 404', async () => {
  const d = (await api(`/payouts/${dateKey(NOW)}/${ids.pool}`)).json() as { orders: Array<{ collectedSom: number; commissionSom: number; openTicket: boolean }>; refunds: Array<{ amountSom: number; status: string }> };
  assert.equal(d.orders.length, 2);
  assert.deepEqual(d.orders.map(o => o.collectedSom).sort(), [30_000, 40_000]);
  assert.ok(d.orders.every(o => o.commissionSom === 5_000));
  assert.equal(d.orders.filter(o => o.openTicket).length, 1);
  assert.deepEqual(d.refunds.map(r => [r.amountSom, r.status]), [[10_000, 'SENT']]);
  assert.equal((await api(`/payouts/${dateKey(NOW)}/${ids.own}`)).statusCode, 404);
  assert.equal((await api(`/payouts/2020-01-01/${ids.pool}`)).statusCode, 404);
});

test('the refund of a cancelled order is not the restaurant\'s cost and is not deducted from the payout', async () => {
  const cancelledTx = await db.incomingTransaction.create({ data: { sourceId: `po-${randomUUID()}`, source: 'test', cardLast4: '0000', amountTiyin: 1_500_000n, occurredAt: new Date() } });
  transactions.push(cancelledTx.id);
  const cancelled = await db.order.create({ data: {
    restaurantId: ids.pool, customerId: ids.customer, addressText: 'x', totalSom: 15_000, createdViaBot: true, status: 'CANCELLED', paymentIsTest: false,
    payment: { create: { restaurantId: ids.pool, amountTiyin: 1_500_000n, status: 'CONFIRMED_MANUAL', isTest: false, cardId: ids.platformCard, matchedTransactionId: cancelledTx.id } },
  } });
  await sentRefund(cancelled.id, 15_000, NOW);
  const today = ((await api('/payouts?days=1')).json() as { days: Array<{ restaurants: Array<{ restaurantId: string; refundsSom: number }> }> }).days[0]!.restaurants.find(r => r.restaurantId === ids.pool)!;
  assert.equal(today.refundsSom, 10_000, 'only the refund of the delivered order counts');
});

type Row = { restaurantId: string; payableSom: number; paid: { amountSom: number } | null };
const todayRow = async () => ((await api('/payouts?days=1')).json() as { days: Array<{ restaurants: Row[] }> }).days[0]!.restaurants.find(r => r.restaurantId === ids.pool)!;

test('"o\'tkazdim": the amount on the screen must still be the amount due; one live mark per restaurant and day, even from two phones', async () => {
  const day = dateKey(NOW);
  const url = `/payouts/${day}/${ids.pool}/paid`;
  assert.equal((await post(url, { expectedSom: 50_000 }, {})).statusCode, 401);
  assert.equal((await post(url, { expectedSom: 50_000, extra: 1 })).statusCode, 400, 'strict body');
  assert.equal((await post(url, { expectedSom: 0 })).statusCode, 400);
  assert.equal((await post(url, { expectedSom: 50_000, note: 'x'.repeat(301) })).statusCode, 400);

  // a stale screen (a refund or a late delivery moved the amount): nothing is written, the new amount is returned
  const stale = await post(url, { expectedSom: 45_000 });
  assert.equal(stale.statusCode, 409);
  assert.deepEqual(stale.json(), { error: 'CHANGED', amountSom: 50_000 });
  assert.equal(await db.payoutMark.count({ where: { restaurantId: ids.pool } }), 0);

  // two phones tap at once: exactly one mark
  const both = await Promise.all([post(url, { expectedSom: 50_000, note: 'Click orqali o\'tkazildi' }), post(url, { expectedSom: 50_000 })]);
  assert.deepEqual(both.map(r => r.statusCode).sort(), [200, 409]);
  assert.equal(both.find(r => r.statusCode === 409)!.json().error, 'ALREADY_PAID');
  assert.equal(await db.payoutMark.count({ where: { restaurantId: ids.pool, day, revokedAt: null } }), 1);
  assert.equal((await todayRow()).paid?.amountSom, 50_000);
  const detail = (await api(`/payouts/${day}/${ids.pool}`)).json() as { paid: { amountSom: number; byName?: string } | null };
  assert.equal(detail.paid?.amountSom, 50_000);
  // who pressed it: only on the administrators' screens, the restaurant's own view never learns it
  const name = await adminDisplayName(adminId);
  assert.deepEqual([detail.paid?.byName, ((await todayRow()).paid as { byName?: string }).byName], [name, name]);
  assert.ok(!JSON.stringify(await payoutReport(1, new Date(), ids.pool)).includes('byName'));
  assert.equal(await db.adminAuditEvent.count({ where: { actorId: adminId, action: 'PAYOUT_MARKED', targetId: ids.pool } }), 1);
});

test('after the mark, a new refund moves the amount: the report shows both numbers so the difference is visible', async () => {
  const first = await db.order.findFirstOrThrow({ where: { restaurantId: ids.pool, status: 'COMPLETED', totalSom: 30_000 } });
  await sentRefund(first.id, 5_000, NOW);
  const row = await todayRow();
  assert.equal(row.payableSom, 45_000);
  assert.equal(row.paid?.amountSom, 50_000, 'the mark keeps what was actually transferred');
});

test('taking the mark back needs a written reason and keeps the row; then it can be marked again', async () => {
  const day = dateKey(NOW);
  const undo = `/payouts/${day}/${ids.pool}/unpaid`;
  assert.equal((await post(undo, { note: 'qisqa' })).statusCode, 400);
  assert.equal((await post(undo, {}, {})).statusCode, 401);
  assert.equal((await post(undo, { note: 'Adashib bosildi, hali o\'tkazmadim' })).statusCode, 200);
  assert.equal((await post(undo, { note: 'Yana bekor qilish urinishi' })).statusCode, 409, 'nothing left to undo');
  const rows = await db.payoutMark.findMany({ where: { restaurantId: ids.pool, day } });
  assert.equal(rows.length, 1);
  assert.ok(rows[0]!.revokedAt && rows[0]!.revokedBy === adminId && rows[0]!.revokeNote);
  assert.equal((await todayRow()).paid, null);
  assert.equal(await db.adminAuditEvent.count({ where: { actorId: adminId, action: 'PAYOUT_UNMARKED', targetId: ids.pool } }), 1);
  // the amount now due is 45 000 and can be marked again (a new row, the old one stays as history)
  assert.equal((await post(`/payouts/${day}/${ids.pool}/paid`, { expectedSom: 45_000 })).statusCode, 200);
  assert.equal(await db.payoutMark.count({ where: { restaurantId: ids.pool, day } }), 2);
});

test('marking refuses a day with nothing due, a future day and an unknown restaurant', async () => {
  const day = dateKey(NOW);
  assert.equal((await post(`/payouts/${day}/${ids.own}/paid`, { expectedSom: 5_000 })).statusCode, 404, 'own-card restaurant has no pool money');
  assert.equal((await post(`/payouts/${day}/nope-${tag}/paid`, { expectedSom: 5_000 })).statusCode, 404);
  const future = dateKey(new Date(Date.now() + 3 * 86_400_000));
  assert.equal((await post(`/payouts/${future}/${ids.pool}/paid`, { expectedSom: 1_000 })).statusCode, 400);
  assert.equal((await post(`/payouts/2026-13-45/${ids.pool}/paid`, { expectedSom: 1_000 })).statusCode, 400);
});

test('the report and the day detail carry whom to call and the last digits of the restaurant\'s own approved cards, never a full number', async () => {
  const phone = '+998901112233';
  await db.restaurant.update({ where: { id: ids.pool }, data: { pickupPhone: phone } });
  const mk = (data: object) => db.card.create({ data: { restaurantId: ids.pool, last4: last4(), holderName: 'TEST', ...data } });
  const tail = last4();
  const good = await mk({ last4: tail, number: `860000000000${tail}` });
  const others = [await mk({ approvalStatus: 'PENDING', active: false }), await mk({ active: false })];
  try {
    const row = (await todayRow()) as unknown as { phone: string | null; cardsLast4: string[] };
    assert.equal(row.phone, phone);
    assert.deepEqual(row.cardsLast4, [good.last4], 'a card that waits for approval or is switched off is not where the money goes');
    const detail = await api(`/payouts/${dateKey(NOW)}/${ids.pool}`);
    assert.equal(detail.json().phone, phone);
    assert.deepEqual(detail.json().cardsLast4, [good.last4]);
    assert.ok(!detail.body.includes(good.number!) && !(await api('/payouts')).body.includes(good.number!));
  } finally {
    await db.card.deleteMany({ where: { id: { in: [good.id, ...others.map(c => c.id)] } } });
  }
});

test('the transfer card: only an administrator sets it, it is checked, replaced and audited, and customers never pay to it', async () => {
  const url = `/payout-cards/${ids.pool}`;
  const first = '8600123456789019', second = '9860123456789012';
  const luhn = (n: string) => { const b = n.slice(0, 15); for (let d = 0; d < 10; d++) { const c = b + d; let s = 0; [...c].reverse().forEach((x, i) => { let v = Number(x); if (i % 2) { v *= 2; if (v > 9) v -= 9; } s += v; }); if (s % 10 === 0) return c; } throw new Error(); };
  const [a, b] = [luhn(first), luhn(second)];
  assert.equal((await post(url, { number: a }, {})).statusCode, 401);
  assert.equal((await post(url, { number: a, extra: 1 })).statusCode, 400);
  const bad = await post(url, { number: a.slice(0, 15) + String((Number(a[15]) + 1) % 10) });
  assert.deepEqual([bad.statusCode, bad.json().error], [400, 'CARD_NUMBER_INVALID']);
  assert.equal((await post(`/payout-cards/nope-${tag}`, { number: a })).statusCode, 404);
  assert.equal(await db.restaurantPayoutCard.count({ where: { restaurantId: ids.pool } }), 0);

  const set = await post(url, { number: a.replace(/(\d{4})(?=\d)/g, '$1 ') });
  assert.equal(set.statusCode, 200);
  assert.equal(set.json().number, a, 'spaces are dropped');
  const card = async () => (await todayRow() as unknown as { payoutCard: string | null }).payoutCard;
  assert.equal(await card(), a);
  assert.equal((await api(`/payouts/${dateKey(NOW)}/${ids.pool}`)).json().payoutCard, a);
  // the same card again writes nothing; a new one replaces it, also when both phones save at once
  assert.equal((await post(url, { number: a })).statusCode, 200);
  const both = await Promise.all([post(url, { number: b }), post(url, { number: b })]);
  assert.deepEqual(both.map(r => r.statusCode), [200, 200]);
  assert.equal(await card(), b);
  const audit = await db.adminAuditEvent.findMany({ where: { actorId: adminId, action: 'PAYOUT_CARD_SET', targetId: ids.pool }, orderBy: { createdAt: 'asc' } });
  assert.deepEqual(audit.map(e => e.details), [{ previousLast4: null, last4: a.slice(-4) }, { previousLast4: a.slice(-4), last4: b.slice(-4) }], 'no full number in the audit table');
  assert.equal(await db.card.count({ where: { number: { in: [a, b] } } }), 0, 'it is not a card the checkout can offer');
});

test('the weekly commission statement skips platform-collected orders, so nothing is billed twice; own-card and cash orders stay', async () => {
  const later = new Date(Date.now() + 10 * 86_400_000); // entries accrued "now" are in a closed week by then
  const pool = (await commissionStatements(later)).find(s => s.restaurantId === ids.pool);
  // the pool restaurant's only entries that remain are the CASH order (the restaurant holds that money itself)
  assert.deepEqual(pool?.due, { count: 1, amountSom: 5_000 });
  const own = (await commissionStatements(later)).find(s => s.restaurantId === ids.own);
  assert.deepEqual(own?.due, { count: 1, amountSom: 5_000 });
  // settling the pool restaurant covers exactly the cash entry, never the platform-collected ones
  const r = await settleRestaurant({ restaurantId: ids.pool, adminId, expectedCount: 1, expectedSom: 5_000, note: 'Naqd buyurtma komissiyasi bankda tekshirildi' }, later);
  assert.equal(r.result, 'SETTLED');
  assert.equal(await db.commissionEntry.count({ where: { restaurantId: ids.pool, settlement: null } }), 3, 'the three platform-collected entries stay unsettled (netted in the payout)');
});

test('the restaurant\'s own finance screen: commission the platform netted is not "unpaid"; own-card and cash commission still is', async () => {
  const pool = await financeSummary(ids.pool, {});
  assert.equal(pool.commission.accruedInPeriod.count, 4, 'every accrual is still listed');
  assert.deepEqual(pool.commission.outstandingLiability, { count: 1, som: 5_000 }, 'only the cash order\'s commission is owed by the restaurant');
  assert.deepEqual(pool.commission.nettedByPlatform, { count: 3, som: 15_000 });
  const list = await financeCommissions(ids.pool, { limit: 20 });
  assert.equal(list.items.filter(i => i.nettedByPlatform).length, 3);
  assert.deepEqual(list.outstandingLiability, { count: 1, som: 5_000 });
  assert.deepEqual(list.nettedByPlatform, { count: 3, som: 15_000 });
  const own = await financeSummary(ids.own, {});
  assert.deepEqual(own.commission.outstandingLiability, { count: 1, som: 5_000 }, 'a restaurant that holds its own money is unchanged');
  assert.deepEqual(own.commission.nettedByPlatform, { count: 0, som: 0 });
});

test('the way paid by card is never the restaurant\'s: not in its payout, its finances or its refund cost', async () => {
  const day = new Date(dayStart(dateKey(NOW)).getTime() - 36 * 3600_000); // a day no other test uses
  const q = { from: dateKey(new Date(NOW.getTime() - 86_400_000)), to: dateKey(NOW) };
  const before = await financeSummary(ids.pool, q);
  const o = await delivered(ids.pool, { cardId: ids.platformCard, som: 40_000, waySom: 17_500, at: day });
  const row = async () => (await payoutReport(5, NOW, ids.pool)).days.find(d => d.date === dateKey(day))!.restaurants.find(r => r.restaurantId === ids.pool)!;
  assert.deepEqual([(await row()).collectedSom, (await row()).payableSom], [40_000, 35_000]);
  assert.equal((await payoutDayDetail(dateKey(day), ids.pool))!.payableSom, 35_000);
  const now = await financeSummary(ids.pool, q);
  const sums = (x: unknown): number[] => (JSON.stringify(x).match(/\d+/g) ?? []).map(Number);
  assert.ok(!sums(now).includes(17_500));
  const diff = sums(now).map((n, i) => n - (sums(before)[i] ?? 0));
  assert.ok(!diff.includes(57_500), 'no figure grew by food + way');
  const line = (await financeOrders(ids.pool, { ...q, limit: 50 })).items.find(x => x.code === o.code)!;
  assert.deepEqual([line.totalSom, line.payment.receivedSom], [40_000, 40_000]);
  await sentRefund(o.id, 57_500, day);
  assert.equal((await row()).refundsSom, 40_000, 'a full refund takes only the food from the restaurant');
});
