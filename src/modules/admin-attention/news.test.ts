import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderNews, orderStartedAt, type NewsOrder } from './news.js';

const now = new Date('2026-12-12T10:00:00Z');
const ago = (m: number): Date => new Date(now.getTime() - m * 60_000);
const since = ago(30);
const order = (over: Partial<NewsOrder> = {}): NewsOrder => ({
  id: 'o1', code: 'K7M2Q', status: 'PAYMENT_PENDING', totalSom: 55_000, createdAt: ago(5), deliveryMode: 'TAXI', paymentVerifiedAt: null,
  rejectedAt: null, rejectReason: null, cancelledAt: null, cancelReason: null, updatedAt: ago(1), restaurant: { name: 'Asl Market' },
  payment: { method: 'CASH', matchedAt: null }, ...over,
});

test('a cash order is news when placed, a card order only when its money came', () => {
  assert.deepEqual(orderNews([order()], since), [{ key: 'NEW_ORDER:o1', kind: 'NEW_ORDER', title: 'Yangi buyurtma · Asl Market', detail: '#K7M2Q · 55 000 söm · naqd', orderCode: 'K7M2Q', at: ago(5).toISOString(), ticketId: null, customerName: null }]);
  assert.deepEqual(orderNews([order({ payment: { method: 'CARD', matchedAt: null } })], since), []);
  const paid = orderNews([order({ status: 'PREPARING', createdAt: ago(50), deliveryMode: 'PICKUP', payment: { method: 'CARD', matchedAt: ago(3) } })], since);
  assert.equal(paid[0]!.detail, '#K7M2Q · 55 000 söm · karta · olib ketadi');
  assert.equal(paid[0]!.at, ago(3).toISOString(), 'the moment the money came, not the moment it was placed');
  assert.equal(orderStartedAt(order({ payment: null })), null);
});

test('an order older than the window is not announced again because something else changed on it', () => {
  assert.deepEqual(orderNews([order({ status: 'READY', createdAt: ago(90) })], since), []);
});

test('a refused or cancelled order is news with its reason; an unpaid one the customer dropped is not', () => {
  const rejected = orderNews([order({ status: 'RESTAURANT_REJECTED', rejectedAt: ago(1), rejectReason: 'UNAVAILABLE' })], since);
  assert.deepEqual(rejected.map(n => [n.kind, n.detail]), [['ORDER_CLOSED', '#K7M2Q · 55 000 söm · Restoran rad etdi: mahsulot tugagan']]);
  assert.deepEqual(orderNews([order({ status: 'CANCELLED', cancelledAt: ago(1), cancelReason: 'CUSTOMER_UNPAID' })], since), []);
  assert.deepEqual(orderNews([order({ status: 'PAYMENT_EXPIRED', payment: { method: 'CARD', matchedAt: null } })], since), []);
});
