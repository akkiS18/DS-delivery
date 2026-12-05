import assert from 'node:assert/strict';
import test from 'node:test';
import {
  _resetLiveLocations,
  clearLiveLocation,
  getLiveLocation,
  LIVE_DB_FLUSH_MS,
  LIVE_STALE_MS,
  recordLiveLocation,
} from './live-location.js';

test('live location RAM cache throttles DB flushes to 25s, preserves heading, expires cleanly', () => {
  _resetLiveLocations();
  const t0 = 1_700_000_000_000;

  const r1 = recordLiveLocation('c1', { lat: 41.91, lng: 65.65, heading: 90 }, t0);
  assert.equal(r1.shouldFlushDb, true);
  assert.deepEqual(getLiveLocation('c1', t0 + 1000), {
    lat: 41.91,
    lng: 65.65,
    heading: 90,
    updatedAt: new Date(t0).toISOString(),
  });

  // 5s later: updated in RAM, NO DB flush needed yet
  const r2 = recordLiveLocation('c1', { lat: 41.9105, lng: 65.6505, heading: 105 }, t0 + 5_000);
  assert.equal(r2.shouldFlushDb, false);
  assert.equal(getLiveLocation('c1', t0 + 6_000)?.lat, 41.9105);
  assert.equal(getLiveLocation('c1', t0 + 6_000)?.heading, 105);

  // Forced flush resets lastDbFlushMs even before 25s
  const r3 = recordLiveLocation('c1', { lat: 41.911, lng: 65.651 }, t0 + 10_000, true);
  assert.equal(r3.shouldFlushDb, true);
  assert.equal(r3.entry.heading, 105); // preserved when heading omitted

  // Wait full flush interval after forced flush
  const r4 = recordLiveLocation('c1', { lat: 41.912, lng: 65.652 }, t0 + 10_000 + LIVE_DB_FLUSH_MS);
  assert.equal(r4.shouldFlushDb, true);

  // Stale location expires after LIVE_STALE_MS
  assert.equal(getLiveLocation('c1', t0 + 10_000 + LIVE_DB_FLUSH_MS + LIVE_STALE_MS + 1), null);

  clearLiveLocation('c1');
  assert.equal(getLiveLocation('c1', t0), null);
});
