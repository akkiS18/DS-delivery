import assert from 'node:assert/strict';
import test from 'node:test';
import { cardState, renderOrderCard, type CardOrder } from './order-card.js';
import { openOrderKeyboard } from './miniapp-launch.js';
import { dangerButton, okButton } from './buttons.js';

// Pure rendering: no database is touched.
const order = (over: Partial<CardOrder> = {}): CardOrder => ({
  code: 'F2SHK', status: 'PREPARING', deliveryMode: 'TAXI', prepChosenMinutes: null, rejectReason: null, cancelReason: null,
  totalSom: 70_000, feeRuleCode: null, serviceFeeSom: null, courierFeeSom: null,
  restaurant: { name: 'Osh <Markazi>', pickupAddress: 'Bozor 1' }, payment: { status: 'CONFIRMED_MANUAL', method: 'CARD' },
  taxiDispatches: [], courierDeliveries: [], items: [{ name: 'Osh & salat', quantity: 2, subtotalSom: 70_000 }], ...over,
});

test('cooking is claimed only after the restaurant accepted', () => {
  assert.equal(cardState(order()), 'PAID');
  assert.equal(cardState(order({ prepChosenMinutes: 20 })), 'COOKING');
  assert.equal(cardState(order({ status: 'PAYMENT_CONFIRMED', payment: { status: 'CASH_ACCEPTED', method: 'CASH' } })), 'COOKING');
});

test('a sent taxi is "on the way", never "delivered"; only a completed order is', () => {
  const sent = order({ status: 'READY', prepChosenMinutes: 20, taxiDispatches: [{ status: 'ASSIGNED' }] });
  assert.equal(cardState(sent), 'ON_WAY');
  assert.ok(renderOrderCard(sent).includes('⚪️ Yetkazildi'));
  assert.equal(cardState({ ...sent, taxiDispatches: [{ status: 'REQUESTED' }] }), 'COOKING');
  assert.equal(cardState({ ...sent, taxiDispatches: [{ status: 'NEEDS_HELP' }] }), 'HELP');
  assert.equal(cardState({ ...sent, status: 'COMPLETED' }), 'DONE');
  assert.ok(renderOrderCard({ ...sent, status: 'COMPLETED' }).includes('✅ Yetkazildi'));
});

test('a fallen-back courier does not hide the taxi that took over', () => {
  const o = order({ status: 'READY', prepChosenMinutes: 20, courierDeliveries: [{ status: 'FALLBACK_TAXI' }], taxiDispatches: [{ status: 'ASSIGNED' }] });
  assert.equal(cardState(o), 'ON_WAY');
});

test('names are escaped, sums and the delivery note are there', () => {
  const t = renderOrderCard(order(), '✅ #F2SHK: to‘lov qabul qilindi.');
  assert.ok(t.startsWith('✅ #F2SHK: to‘lov qabul qilindi.\n'));
  assert.ok(t.includes('Osh &lt;Markazi&gt;') && t.includes('2 × Osh &amp; salat'));
  assert.ok(/Jami: 70\D?000 so‘m/.test(t) && t.includes('Taksi haqi bunga kirmaydi.'));
  assert.ok(!t.includes('Naqd'));
});

test('courier fee joins the total; free units, long lists and the platform line are shown', () => {
  const t = renderOrderCard(order({ deliveryMode: 'COURIER', courierFeeSom: 10_000, feeRuleCode: 'LINE_5000', serviceFeeSom: 5_000, payment: { status: 'CASH_ACCEPTED', method: 'CASH' },
    items: Array.from({ length: 14 }, (_, i) => ({ name: `T${i}`, quantity: 1, subtotalSom: i ? 5_000 : 0 })) }));
  assert.ok(/Jami: 80\D?000/.test(t) && t.includes('1 × T0 — bepul') && t.includes('… yana 2 xil') && t.includes('Platforma xizmati') && t.includes('Naqd: kuryerga berasiz.'));
  assert.ok(!t.includes('Taksi haqi'));
});

test('a cancelled order has the reason and no progress line', () => {
  const t = renderOrderCard(order({ status: 'CANCELLED', cancelReason: 'RESTAURANT_OUT_OF_STOCK' }));
  assert.ok(t.startsWith('❌ #F2SHK: buyurtma bekor qilindi. Sabab: mahsulot tugagan.') && !t.includes('⚪️'));
});

test('pickup speaks about collecting, not delivering', () => {
  const t = renderOrderCard(order({ status: 'READY', deliveryMode: 'PICKUP', prepChosenMinutes: 20 }));
  assert.ok(t.includes('olib keting. Manzil: Bozor 1') && t.includes('🟢 <b>Olib ketishga tayyor</b>') && !t.includes('Yetkazildi') && !t.includes('Taksi'));
});

test('the open button carries the order in the query; none without a Mini App', () => {
  const was = { on: process.env.MINIAPP_ENABLED, url: process.env.MINIAPP_URL };
  try {
    process.env.MINIAPP_ENABLED = 'true'; process.env.MINIAPP_URL = 'https://x.test/app/';
    assert.ok(JSON.stringify(openOrderKeyboard('abc')).includes('"https://x.test/app/?tgWebAppStartParam=o_abc"'));
    delete process.env.MINIAPP_URL;
    assert.deepEqual(openOrderKeyboard('abc'), {});
  } finally {
    for (const [k, v] of [['MINIAPP_ENABLED', was.on], ['MINIAPP_URL', was.url]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

test('button colours use the three values Telegram accepts', () => {
  assert.equal((okButton('a', 'b') as { style?: string }).style, 'success');
  assert.equal((dangerButton('a', 'b') as { style?: string }).style, 'danger');
});
