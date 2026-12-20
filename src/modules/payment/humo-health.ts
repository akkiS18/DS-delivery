import { GmailHealth, type GmailStatus } from './gmail-health.js';

/**
 * Operational state of the Humocard Telegram readers, one per account ("slot", see humo-telegram.ts). Same rules as the Gmail reader: a failed or
 * hanging poll stops being "ok". Each account sees only its own owner's cards, so the whole is as good as its worst account: one account down means
 * money on that person's card goes unseen.
 */
const WORST_FIRST: GmailStatus[] = ['down', 'degraded', 'starting'];

export class HumoHealth {
  private readonly readers = new Map<string, GmailHealth>();

  /** The state of one account; asking for it registers the account, so one that never gets to start is not "ok". */
  reader(slot: string): GmailHealth {
    let r = this.readers.get(slot);
    if (!r) { r = new GmailHealth(); r.enable(30_000); this.readers.set(slot, r); }
    return r;
  }
  /** Test/shutdown helper. */
  reset(): void { this.readers.clear(); }

  status(now = Date.now()): GmailStatus {
    if (!this.readers.size) return 'disabled';
    const all = [...this.readers.values()].map(r => r.status(now));
    return WORST_FIRST.find(s => all.includes(s)) ?? 'ok';
  }
}

export const humoHealth = new HumoHealth();
