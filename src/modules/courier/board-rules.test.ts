import assert from 'node:assert/strict';
import test from 'node:test';
import { boardPosition, boardState, boardTotals, sortBoard } from './board-rules.js';

const NOW = Date.parse('2026-12-05T12:00:00Z');

test('state: carrying food wins, then block, duty, GPS', () => {
  assert.equal(boardState({ isOnline: false, effectiveOnline: false, blocked: true, activeCount: 1 }), 'DELIVERING');
  assert.equal(boardState({ isOnline: false, effectiveOnline: false, blocked: true, activeCount: 0 }), 'BLOCKED');
  assert.equal(boardState({ isOnline: false, effectiveOnline: false, blocked: false, activeCount: 0 }), 'OFF');
  assert.equal(boardState({ isOnline: true, effectiveOnline: false, blocked: false, activeCount: 0 }), 'GPS_STALE');
  assert.equal(boardState({ isOnline: true, effectiveOnline: true, blocked: false, activeCount: 0 }), 'ONLINE');
});

test('position: the fresher of RAM and database; never for an off-duty courier without an order', () => {
  const stored = { lat: 40.1, lng: 65.3, at: new Date(NOW - 60_000) };
  const live = { lat: 40.2, lng: 65.4, atMs: NOW - 5_000 };
  assert.deepEqual(boardPosition({ onDutyOrCarrying: true, live, stored, nowMs: NOW }), { lat: 40.2, lng: 65.4, at: new Date(NOW - 5_000).toISOString(), ageSec: 5 });
  assert.equal(boardPosition({ onDutyOrCarrying: true, live: null, stored, nowMs: NOW })!.ageSec, 60);
  assert.equal(boardPosition({ onDutyOrCarrying: true, live: { ...live, atMs: NOW - 120_000 }, stored, nowMs: NOW })!.lat, 40.1);
  assert.equal(boardPosition({ onDutyOrCarrying: false, live, stored, nowMs: NOW }), null);
  assert.equal(boardPosition({ onDutyOrCarrying: true, live: null, stored: { lat: null, lng: null, at: null }, nowMs: NOW }), null);
});

test('totals and order of the list', () => {
  const m = (card: number, ds: number) => ({ cardEarningDueSom: card, dsShareDebtSom: ds, netPayoutDueSom: Math.max(0, card - ds), cashFoodHeldSom: 0, earnedTodaySom: card });
  const rows = sortBoard([
    { name: 'B', state: 'OFF' as const, activeCount: 0, money: m(0, 3_000) },
    { name: 'A', state: 'ONLINE' as const, activeCount: 0, money: m(20_000, 2_000) },
    { name: 'C', state: 'DELIVERING' as const, activeCount: 2, money: m(10_000, 0) },
  ]);
  assert.deepEqual(rows.map(r => r.name), ['C', 'A', 'B']);
  const t = boardTotals(rows);
  assert.equal(t.onDuty, 2);
  assert.equal(t.delivering, 1);
  assert.equal(t.activeOrders, 2);
  assert.equal(t.cardEarningDueSom, 30_000);
  assert.equal(t.dsShareDebtSom, 5_000);
  assert.equal(t.netPayoutDueSom, 28_000);
});
