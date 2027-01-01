import type { Failure } from './errors';
import type { Host, Method, Picture, Reply } from './host';

export type Result<T> = { ok: true; data: T } | ({ ok: false } & Failure);

/** One door to the server. 401 on anything but the sign-in itself means the session is over. */
export class Api {
  constructor(private readonly host: Host, private readonly onSignedOut: () => void) {}

  private read<T>(path: string, r: Reply): Result<T> {
    if (r.status >= 200 && r.status < 300) return { ok: true, data: r.body as T };
    const b = (r.body && typeof r.body === 'object' ? r.body : {}) as Record<string, unknown>;
    if (r.status === 401 && !path.startsWith('/auth/')) this.onSignedOut();
    const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);
    return { ok: false, status: r.status, error: text(b.error), detail: text(b.byName) ?? text(b.zoneName) ?? text(b.name) ?? text(b.detail) ?? text(b.reason), retryAfterSeconds: typeof b.retryAfterSeconds === 'number' ? b.retryAfterSeconds : null };
  }
  async send<T>(method: Method, path: string, body?: unknown): Promise<Result<T>> { return this.read<T>(path, await this.host.api(method, `/api/v1/admin${path}`, body)); }
  async upload<T>(path: string, p: Picture): Promise<Result<T>> { return this.read<T>(path, await this.host.upload(`/api/v1/admin${path}`, p)); }
  get<T>(path: string): Promise<Result<T>> { return this.send('GET', path); }
  post<T>(path: string, body: unknown): Promise<Result<T>> { return this.send('POST', path, body); }
}
