import assert from 'node:assert/strict';
import test from 'node:test';
import { callCardAdmin, renderCallCard, telText, type CallOrder } from './call-cards.js';

// Pure rendering: no database is touched.
const order = (over: Partial<CallOrder> = {}): CallOrder => ({
  code: 'GDQ2D', status: 'PREPARING', deliveryMode: 'COURIER', prepChosenMinutes: 20, rejectReason: null, cancelReason: null,
  totalSom: 81_000, feeRuleCode: null, serviceFeeSom: null, courierFeeSom: 12_000, taxiFareSom: 12_000,
  addressText: 'Poliklinika <yaqinida>', deliveryLat: 40.02, deliveryLng: 65.66, phoneSnapshot: '90 111 22 33',
  restaurant: { name: 'Osh & Co', pickupAddress: null, pickupPhone: '+998 91 000-00-01', pickupPhone2: '998910000002', pickupLat: null, pickupLng: null },
  customer: { displayName: 'Ali', phone: '+998999999999' }, payment: { status: 'CONFIRMED_MANUAL', method: 'CARD' },
  taxiDispatches: [], courierDeliveries: [{ status: 'ASSIGNED', courier: { name: 'Vali', phone: '+998930000003' } }],
  items: [{ name: 'Lagmon', quantity: 2, subtotalSom: 81_000 }], ...over,
});

test('numbers are written without spaces so an iPhone can dial them', () => {
  assert.equal(telText('+998 90 123-45-67'), '+998901234567');
  assert.equal(telText('901234567'), '+998901234567');
  assert.equal(telText('998901234567'), '+998901234567');
  assert.equal(telText('  '), null);
  assert.equal(telText('102'), '102');
});

test('only the first administrator, and nobody when switched off or not set', () => {
  assert.equal(callCardAdmin({ SUPPORT_ADMIN_1_TELEGRAM_ID: '3111', SUPPORT_ADMIN_2_TELEGRAM_ID: '5222' }), '3111');
  assert.equal(callCardAdmin({ SUPPORT_ADMIN_2_TELEGRAM_ID: '5222' }), null);
  assert.equal(callCardAdmin({ SUPPORT_ADMIN_1_TELEGRAM_ID: '3111', ADMIN_CALL_CARDS: 'false' }), null);
});

test('the card names everybody who can be phoned; the number given for this order wins', () => {
  const t = renderCallCard(order());
  assert.ok(t.includes('Osh &amp; Co: +998910000001, +998910000002'));
  assert.ok(t.includes('Mijoz Ali: +998901112233') && !t.includes('999999999'));
  assert.ok(t.includes('Kuryer Vali: +998930000003') && t.includes('Yo‘l haqi 12 000 so‘m') && t.includes('Taom 81 000 so‘m, karta'));
  assert.ok(t.includes('Poliklinika &lt;yaqinida&gt;') && t.includes('2 × Lagmon'));
});

test('an order that went over to a taxi shows the taxi, not the courier who did not take it', () => {
  const t = renderCallCard(order({ deliveryMode: 'TAXI', status: 'READY', courierDeliveries: [{ status: 'FALLBACK_TAXI', courier: null }], taxiDispatches: [{ status: 'ASSIGNED', taxiCompany: { name: 'Ziyo' } }] }));
  assert.ok(t.includes('Taksi: Ziyo') && !t.includes('Kuryer') && t.includes('yo‘lda'));
});

test('missing numbers are said plainly; a pickup has no address', () => {
  const o = order({ deliveryMode: 'PICKUP', courierDeliveries: [], phoneSnapshot: null, customer: { displayName: null, phone: null } });
  o.restaurant = { ...o.restaurant, pickupPhone: null, pickupPhone2: null };
  const t = renderCallCard(o);
  assert.ok(t.includes('Osh &amp; Co: telefon raqami yo‘q') && t.includes('Mijoz: telefon raqami yo‘q') && !t.includes('📍') && !t.includes('Yo‘l haqi'));
});
