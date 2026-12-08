import { courierAppEnabled } from '../../lib/features.js';
import { runCourierDispatchCycle } from './dispatch.js';
import { runCourierWatchdogCycle } from './watchdog.js';

const intervalSeconds = Number(process.env.COURIER_WORKER_INTERVAL_SECONDS ?? 5);
if (!Number.isSafeInteger(intervalSeconds) || intervalSeconds < 2 || intervalSeconds > 300) {
  throw new Error('COURIER_WORKER_INTERVAL_SECONDS noto‘g‘ri');
}

/**
 * Periodically advances the DB-backed courier offer chain (40s timeouts, nearest-courier offers,
 * re-offer rounds, 10-minute admin escalation, and optional taxi backup fallback), then the K8 watchdog (silent / late couriers,
 * route statistics, raw GPS point retention).
 * Silent no-op when COURIER_APP_ENABLED is not true.
 */
export function startCourierDispatcher(log?: { error: (obj: unknown, msg: string) => void }): () => void {
  let busy = false;
  const tick = async () => {
    if (busy || !courierAppEnabled()) return;
    busy = true;
    try {
      await runCourierDispatchCycle();
      await runCourierWatchdogCycle();
    } catch (err) {
      if (log) log.error({ err }, 'Courier dispatch cycle failed');
      else console.error('[COURIER DISPATCH]', err);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalSeconds * 1000);
  void tick();
  return () => clearInterval(timer);
}
