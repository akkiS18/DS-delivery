import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADMIN_ESCALATION_MS,
  pickNearestCandidate,
  shouldEscalateSearch,
  type DispatchCandidate,
} from './dispatch-rules.js';

const NOW = new Date('2026-12-04T12:00:00Z');
const REST: [number, number] = [40.025, 65.660];

function cand(id: string, overrides: Partial<DispatchCandidate> = {}): DispatchCandidate {
  return {
    id,
    isActive: true,
    isOnline: true,
    lastLat: 40.026,
    lastLng: 65.660,
    lastLocationAt: new Date(NOW.getTime() - 10_000),
    hasPendingOffer: false,
    activeDeliveries: [],
    cashBlocked: false,
    ...overrides,
  };
}

test('pickNearestCandidate: picks nearest eligible online courier and skips tried/busy/blocked', () => {
  const near = cand('c-near', { lastLat: 40.0255, lastLng: 65.660 });
  const far = cand('c-far', { lastLat: 40.04, lastLng: 65.660 });
  const stale = cand('c-stale', { lastLat: 40.0251, lastLng: 65.660, lastLocationAt: new Date(NOW.getTime() - 180_000) });
  const pending = cand('c-pending', { lastLat: 40.0251, lastLng: 65.660, hasPendingOffer: true });
  const cashBlocked = cand('c-cash', { lastLat: 40.0251, lastLng: 65.660, cashBlocked: true });
  const otherRest = cand('c-other', {
    lastLat: 40.0251,
    lastLng: 65.660,
    activeDeliveries: [{ restaurantId: 'rest-2', status: 'ASSIGNED', sameWay: true }],
  });
  const pickedUp = cand('c-picked', {
    lastLat: 40.0251,
    lastLng: 65.660,
    activeDeliveries: [{ restaurantId: 'rest-1', status: 'PICKED_UP', sameWay: true }],
  });
  const batchOk = cand('c-batch', {
    lastLat: 40.030,
    lastLng: 65.660,
    activeDeliveries: [{ restaurantId: 'rest-1', status: 'ASSIGNED', sameWay: true }],
  });

  const first = pickNearestCandidate({
    restaurantPoint: REST,
    restaurantId: 'rest-1',
    isCashOrder: true,
    candidates: [far, stale, pending, otherRest, pickedUp, batchOk, near],
    triedInRound: new Set(),
    now: NOW,
  });
  assert.equal(first?.courierId, 'c-near');
  assert.ok((first?.distanceM ?? 9999) < 100);

  // Tried c-near -> next is c-batch (same restaurant before pickup, ~556 m), then c-far (~1668 m)
  const second = pickNearestCandidate({
    restaurantPoint: REST,
    restaurantId: 'rest-1',
    isCashOrder: true,
    candidates: [far, batchOk, near],
    triedInRound: new Set(['c-near']),
    now: NOW,
  });
  assert.equal(second?.courierId, 'c-batch');

  // Cash limit is removed: even a courier flagged cashBlocked is eligible for a cash order
  const cashFlagPick = pickNearestCandidate({
    restaurantPoint: REST,
    restaurantId: 'rest-1',
    isCashOrder: true,
    candidates: [far, cashBlocked],
    triedInRound: new Set(),
    now: NOW,
  });
  assert.equal(cashFlagPick?.courierId, 'c-cash');
});

test('shouldEscalateSearch: triggers once after 10 minutes', () => {
  const started = new Date(NOW.getTime() - ADMIN_ESCALATION_MS + 1000);
  assert.equal(shouldEscalateSearch({ searchStartedAt: started, adminEscalatedAt: null, now: NOW }), false);

  const due = new Date(NOW.getTime() - ADMIN_ESCALATION_MS);
  assert.equal(shouldEscalateSearch({ searchStartedAt: due, adminEscalatedAt: null, now: NOW }), true);
  assert.equal(shouldEscalateSearch({ searchStartedAt: due, adminEscalatedAt: NOW, now: NOW }), false);
});
