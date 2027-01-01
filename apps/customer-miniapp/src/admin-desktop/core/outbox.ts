import { failText } from './errors';
import type { Result } from './api';

/** Messages on their way: shown at once, sent one after another, and a failed one is sent again with the same key, so nobody ever gets it twice. */
export interface Out { key: string; chat: string; path: string; text: string; error: string | null }

export class Outbox {
  list: Out[] = [];
  private readonly lines = new Map<string, Promise<void>>();
  constructor(private readonly post: (path: string, body: unknown) => Promise<Result<unknown>>, private readonly changed: () => void, private readonly sent: (chat: string, answer: unknown) => Promise<void>,
    private readonly newKey: () => string = () => crypto.randomUUID()) {}

  of(chat: string): Out[] { return this.list.filter(o => o.chat === chat); }
  send(chat: string, path: string, text: string): Promise<void> {
    const o: Out = { key: this.newKey(), chat, path, text, error: null };
    this.list = [...this.list, o];
    this.changed();
    return this.queue(o);
  }
  again(key: string): Promise<void> {
    const o = this.list.find(x => x.key === key);
    if (!o?.error) return Promise.resolve();
    this.put(key, null);
    return this.queue(o);
  }
  drop(key: string): void { this.list = this.list.filter(o => o.key !== key); this.changed(); }

  private put(key: string, error: string | null): void { this.list = this.list.map(o => (o.key === key ? { ...o, error } : o)); this.changed(); }
  private queue(o: Out): Promise<void> {
    const next = (this.lines.get(o.chat) ?? Promise.resolve()).then(async () => {
      const r = await this.post(o.path, { clientKey: o.key, text: o.text });
      if (!r.ok) { this.put(o.key, failText(r)); return; }
      await this.sent(o.chat, r.data).catch(() => undefined); // the conversation is read again first, so the message never blinks
      this.drop(o.key);
    });
    this.lines.set(o.chat, next);
    return next;
  }
}
