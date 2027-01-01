import { describe, expect, it, vi } from 'vitest';
import { answerMoney } from '../src/admin-desktop/demoMoney';
import { accountOf, dayShort, groupCard, lineText, moneyTarget, moveOk, nextTask, noteOk, paidDifference, paidState, payoutsCsv, referenceOk, refundsCsv, settleNote, tasksOf, type Answers, type PayoutRow, type Refund } from '../src/admin-desktop/core/money';
import { daysIn, ownPeriod, periodOf, periodText, stepPeriod } from '../src/admin-desktop/core/period';
import { compact, countDelta, niceTop, pctDelta, reportCsv, reportPath, revenueBars, shopSide, workHours, type Report } from '../src/admin-desktop/core/report';
import { shiftDay } from '../src/admin-desktop/core/format';

vi.hoisted(() => { (globalThis as { location?: unknown }).location ??= { search: '' }; }); // the invented server reads its switches from the address

const row = (name: string, payableSom: number, p: Partial<PayoutRow> = {}): PayoutRow => ({ restaurantId: name.toLowerCase(), name, orders: 2, collectedSom: payableSom + 10_000, commissionSom: 10_000, refundsSom: 0, payableSom, withOpenTicket: 0, paid: null, phone: null, cardsLast4: [], payoutCard: '9860010112345678', ...p });
const refund = (id: string, p: Partial<Refund> = {}): Refund => ({ id, number: 1, orderCode: id.toUpperCase(), restaurantName: 'Turon', status: 'APPROVED', kind: 'X', reason: null, paidSom: 50_000, approvedSom: 40_000, requestedAt: '2026-12-30T10:00:00Z', lastAt: '2026-12-30T10:00:00Z', canConfirm: false, byPlatform: true, canSend: true, restaurantPhone: null, customerName: '=Botir', customerPhone: '+998901234567', decidedAt: null, sentAt: null, confirmedAt: null, ...p });
const paid = (amountSom: number) => ({ amountSom, at: '2026-12-29T15:00:00Z', byName: 'Sulton' });
const sum = (count: number, amountSom: number) => ({ count, amountSom });
const answers: Answers = {
  money: { reviews: [{ id: 'm1', cardLast4: '8167', amountSom: 1, occurredAt: '2026-12-30T10:00:00Z', reason: null, reasonText: '', source: '', restaurantName: null, candidates: [] }], stale: [{ orderCode: 'B', restaurantName: 'B', restaurantPhone: null, amountSom: 1, matchedAt: '2026-12-30T11:00:00Z' }, { orderCode: 'A', restaurantName: 'A', restaurantPhone: null, amountSom: 1, matchedAt: '2026-12-30T10:00:00Z' }], actions: [] },
  payouts: { inProgress: [], days: [{ date: '2026-12-30', restaurants: [row('Turon', 100), row('Asl', 0), row('Boboşer', 200)] }, { date: '2026-12-29', restaurants: [row('Turon', 300), row('Sifat', 90, { paid: paid(100) }), row('Şirin', 70, { paid: paid(70) })] }] },
  refunds: { open: [refund('r1'), refund('r2', { status: 'DISPUTED', requestedAt: '2026-12-31T10:00:00Z' }), refund('r3', { status: 'SENT', canSend: false })], recent: [] },
  commission: { statements: [{ restaurantId: 'x', name: 'X', phone: null, due: sum(2, 10_000), held: sum(0, 0), current: sum(0, 0) }, { restaurantId: 'y', name: 'Y', phone: null, due: sum(9, 45_000), held: sum(0, 0), current: sum(0, 0) }, { restaurantId: 'z', name: 'Z', phone: null, due: sum(0, 0), held: sum(1, 5000), current: sum(3, 15_000) }] },
};

describe('the queue of money', () => {
  const list = tasksOf(answers);
  it('stands in the order it is done: stuck money, refunds (disputed first), unknown money, moved sums, the oldest day to pay, the biggest debt', () => {
    expect(list.map(t => t.key)).toEqual(['stale:A:2026-12-30T10:00:00Z', 'stale:B:2026-12-30T11:00:00Z', 'refund:r2', 'refund:r1', 'review:m1', 'day:2026-12-29:sifat', 'day:2026-12-29:turon', 'day:2026-12-30:boboşer', 'day:2026-12-30:turon', 'get:y', 'get:x']);
    expect(list.map(t => t.group)).toEqual([...Array(6).fill('FIRST'), ...Array(3).fill('PAY'), 'GET', 'GET']);
  });
  it('a refund is the agreed sum, not what was paid', () => expect(list.find(t => t.key === 'refund:r1')!.som).toBe(40_000));
  it('a missing answer leaves out its own part only', () => expect(tasksOf({ ...answers, payouts: null }).map(t => t.group)).not.toContain('PAY'));
  it('after a mark the next one below comes, at the end the one above', () => {
    expect(nextTask(list, 'day:2026-12-29:turon')).toBe('day:2026-12-30:boboşer');
    expect(nextTask(list, 'get:x')).toBe('get:y');
    expect(nextTask(list.slice(0, 1), list[0]!.key)).toBeNull();
  });
  it('leads from a problem to where it is solved, and leaves other problems alone', () => {
    expect(moneyTarget('MONEY_REVIEW:m1')).toEqual({ tab: 'queue', key: 'review:m1' });
    expect(moneyTarget('REFUND_DISPUTED:r2')).toEqual({ tab: 'queue', key: 'refund:r2' });
    expect(moneyTarget('CARD_TURN_HIGH:c1')?.tab).toBe('cards');
    expect(moneyTarget('READY_NO_TAXI:o1')).toBeNull();
    expect(moneyTarget('NEW_ORDER:x')).toBeNull();
  });
});

describe('what may be marked', () => {
  it('knows a paid day whose sum moved', () => {
    expect([row('a', 5), row('a', 0), row('a', 5, { paid: paid(5) }), row('a', 5, { paid: paid(6) })].map(paidState)).toEqual(['WAITING', 'NONE', 'PAID', 'CHANGED']);
    expect(paidDifference(100, 90)).toMatch(/^10\s?söm ortiqça/);
    expect(paidDifference(90, 100)).toMatch(/kam ketgan$/);
  });
  it('checks what is typed like the server', () => {
    expect([referenceOk('123'), referenceOk('abcd'), referenceOk(' 1234 '), referenceOk('1'.repeat(65))]).toEqual([false, false, true, false]);
    expect([noteOk('qisqa     '), noteOk('o‘n belgidan uzun')]).toEqual([false, true]);
    expect([moveOk(0, true, 0), moveOk(10_000_000, true, 0), moveOk(10_000_001, true, 0), moveOk(500, false, 400), moveOk(400, false, 400), moveOk(1, false, -5)]).toEqual([false, true, false, false, true, false]);
  });
  it('writes the settlement note by itself, long enough for the server', () => {
    const t = Date.parse('2027-01-01T09:20:00Z');
    expect(settleNote('CASH', t)).toBe('Naqd berdi, 1-yanvar 14:20');
    expect(noteOk(settleNote('CARD', t))).toBe(true);
  });
  it('reads one account of a courier, also from an older server', () => {
    expect(accountOf({ balanceSom: -5, earnedTodaySom: 0, cardEarningDueSom: 9, cashFoodHeldSom: 0, dsShareDebtSom: 0 })).toBe(-5);
    expect(accountOf({ earnedTodaySom: 0, cardEarningDueSom: 9, cashFoodHeldSom: 20, dsShareDebtSom: 1 })).toBe(-12);
    expect(lineText({ id: '1', at: '', orderCode: 'AB', kind: 'CASH', amountSom: -1, cardSom: 0, dsShareSom: 2400 })[1]).toMatch(/^naqd olgan/);
  });
  it('a pause in days', () => expect([dayShort('2027-01-01', '2027-01-01'), dayShort('2026-12-31', '2027-01-01'), dayShort('2026-12-29', '2027-01-01')]).toEqual(['Bugun (tugamagan)', 'Keça', '29-dekabr']));
});

describe('files for Excel', () => {
  it('never carry a full card number, and a name cannot become a formula', () => {
    const t = payoutsCsv([{ date: '2026-12-29', row: row('Turon', 100, { paid: paid(100) }) }]);
    expect(t).toContain('***5678'); expect(t).not.toContain('9860010112345678'); expect(t).toContain('Sulton');
    expect(refundsCsv([refund('r1')])).toContain("'=Botir");
  });
  it('groups a card like the card itself', () => expect(groupCard('9860010112345678').replace(/\u00a0/g, ' ')).toBe('9860 0101 1234 5678'));
});

describe('periods', () => {
  const today = '2027-01-01';
  it('week, month and steps never reach the future', () => {
    expect(periodOf('WEEK', undefined, today)).toEqual({ span: 'WEEK', from: '2026-12-26', to: today });
    const m = periodOf('MONTH', undefined, today);
    expect(m).toEqual({ span: 'MONTH', from: today, to: today });
    expect(stepPeriod(m, 1, today)).toBeNull();
    const dec = stepPeriod(m, -1, today)!;
    expect([dec.from, dec.to]).toEqual(['2026-12-01', '2026-12-31']);
    expect(stepPeriod(stepPeriod(dec, -1, today)!, 1, today)).toEqual(dec);
    expect(stepPeriod(dec, 1, today)).toEqual(m);
    expect(stepPeriod({ span: 'MONTH', from: '2026-03-01', to: '2026-03-31' }, -1, today)).toEqual({ span: 'MONTH', from: '2026-02-01', to: '2026-02-28' });
    expect(stepPeriod({ span: 'DAY', from: today, to: today }, -1, today)).toEqual({ span: 'DAY', from: '2026-12-31', to: '2026-12-31' });
  });
  it('two dates in any order, cut to a year and to today', () => {
    expect(ownPeriod('2026-12-20', '2026-12-10', today)).toEqual({ span: 'OWN', from: '2026-12-10', to: '2026-12-20' });
    expect(daysIn(ownPeriod('2020-01-01', '2030-01-01', today))).toBe(366);
    expect(ownPeriod('2030-01-01', '2030-02-01', today)).toEqual({ span: 'OWN', from: today, to: today });
  });
  it('reads like a person writes', () => {
    expect(periodText({ from: '2026-12-01', to: '2026-12-31' }, today)).toBe('1–31-dekabr');
    expect(periodText({ from: '2026-12-26', to: today }, today)).toBe('26-dekabr – 1-yanvar');
    expect(periodText({ from: today, to: today }, today)).toBe('Bugun, 1-yanvar');
  });
});

describe('the report', () => {
  const get = (q: string): Report => answerMoney('GET', `/api/v1/admin/reports?${q}`, {})!.body as Report;
  it('asks for a period, or for everything', () => {
    expect(reportPath({ span: 'DAY', from: 'a', to: 'b' }, 'r')).toBe('/reports?from=a&to=b&restaurantId=r');
    expect(reportPath({ span: 'ALL', from: 'a', to: 'b' }, '')).toBe('/reports?all=1');
  });
  it('one day by hours, a month by days, a long time by months; the sum stays the same', () => {
    const to = '2026-12-31', total = (r: Report): number => r.byDay.reduce((n, d) => n + d.revenueSom, 0);
    expect(revenueBars(get(`from=${to}&to=${to}`)).title).toMatch(/^Soatlar/);
    expect(revenueBars(get(`from=2026-12-01&to=${to}`)).bars).toHaveLength(31);
    const year = get(`from=${shiftDay(to, -200)}&to=${to}`), m = revenueBars(year);
    expect(m.title).toMatch(/^Oylar/); expect(m.bars.length).toBeLessThan(9);
    expect(m.bars.reduce((n, b) => n + b.value, 0)).toBe(total(year));
  });
  it('the axis ends at a round number above the highest column', () => {
    expect([0, 1, 7, 23, 970_000, 1_200_000, 5_000_000].map(niceTop)).toEqual([1, 1, 8, 30, 1_000_000, 2_000_000, 5_000_000]);
    expect([compact(0), compact(1_500_000)]).toEqual(['0', '1,5 mln']);
  });
  it('says better or worse, and nothing when there is nothing to compare', () => {
    expect([pctDelta(24), pctDelta(-4), pctDelta(0), pctDelta(null)]).toEqual([{ text: '24% köp', tone: 'good' }, { text: '4% kam', tone: 'bad' }, { text: 'özgarmagan', tone: '' }, null]);
    expect(countDelta(3, 9, 'ta', 'köp', 'kam', true)).toEqual({ text: '6 ta kam', tone: 'good' });
    expect(countDelta(9, 3, 'ta', 'köp', 'kam', true)?.tone).toBe('bad');
    expect(countDelta(9, undefined, 'ta', 'köp', 'kam')).toBeNull(); // an older server
  });
  it('counts the restaurant’s own cancellations and keeps the working hours together', () => {
    const r = get('from=2026-12-31&to=2026-12-31');
    expect(shopSide({ ...r, cancelReasons: [{ key: 'RESTAURANT_REJECTED:BUSY', label: '', count: 3 }, { key: 'RESTAURANT_EXPIRED', label: '', count: 2 }, { key: 'CUSTOMER', label: '', count: 9 }] })).toBe(5);
    const h = workHours({ ...r, byHour: r.byHour.map(x => ({ ...x, total: x.hour === 1 ? 1 : 0 })) });
    expect([h[0]!.hour, h.at(-1)!.hour]).toEqual([1, 22]);
    expect(reportCsv(r, { span: 'DAY', from: '2026-12-31', to: '2026-12-31' }, 'hammasi')).toContain('Bekor sababi;Soni');
  });
});
