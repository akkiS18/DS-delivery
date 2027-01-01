import type { Notice } from './problems';

/**
 * The page never calls the server itself and never sees the session token: the Windows program does (HostBridge.cs). A message is {id, kind, ...};
 * the answer comes back with the same id. In a plain browser (development) the demo host answers instead.
 */
export interface Reply { status: number; body: unknown }
export interface AppInfo { signedIn: boolean; version: string; autostart: boolean; seenNews: string[] | null; /** Where the public pictures stand. */ server?: string }
export type HostEvent = { event: 'tick' } | { event: 'active'; active: boolean } | { event: 'courier'; id: string; lat: number; lng: number } | { event: 'notice'; key: string; action: 'open' | 'later' | 'close' };

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
/** A picture ready to be sent: shrunk, without its data: address. */
export interface Picture { type: 'image/jpeg' | 'image/webp'; data: string }

export interface Host {
  api(method: Method, path: string, body?: unknown): Promise<Reply>;
  upload(path: string, p: Picture): Promise<Reply>;
  /** A picture that needs the session (a slide that is still off) as a data: address. */
  picture(path: string): Promise<string | null>;
  info(): Promise<AppInfo>;
  window(cmd: 'min' | 'max' | 'close' | 'show'): void;
  notices(list: Notice[]): void;
  copy(text: string): void;
  /** Asks where to put the file and writes it. */
  save(name: string, text: string): Promise<'saved' | 'cancelled' | 'failed'>;
  autostart(on: boolean): Promise<boolean>;
  rememberNews(keys: string[]): void;
  signOutLocal(): void;
  listen(fn: (e: HostEvent) => void): () => void;
}

interface WebView { postMessage(m: unknown): void; addEventListener(t: 'message', fn: (e: { data: unknown }) => void): void }
declare global { interface Window { chrome?: { webview?: WebView } } }

export function windowsHost(view: WebView): Host {
  let next = 1;
  const waiting = new Map<number, (v: unknown) => void>();
  const listeners = new Set<(e: HostEvent) => void>();
  view.addEventListener('message', e => {
    const m = e.data as { id?: number; result?: unknown } & Partial<HostEvent>;
    if (typeof m.id === 'number') { waiting.get(m.id)?.(m.result); waiting.delete(m.id); }
    else if (m.event) listeners.forEach(fn => fn(m as HostEvent));
  });
  const ask = <R>(kind: string, data: object = {}): Promise<R> => new Promise(done => {
    const id = next++;
    waiting.set(id, done as (v: unknown) => void);
    view.postMessage({ id, kind, ...data });
  });
  const tell = (kind: string, data: object = {}): void => view.postMessage({ id: 0, kind, ...data });
  return {
    api: (method, path, body) => ask<Reply>('api', { method, path, body: body === undefined ? null : JSON.stringify(body) }),
    upload: (path, p) => ask<Reply>('upload', { path, ...p }),
    picture: path => ask<string | null>('picture', { path }),
    info: () => ask<AppInfo>('info'),
    window: cmd => tell('window', { cmd }),
    notices: list => tell('notices', { list }),
    copy: text => tell('copy', { text }),
    save: (name, text) => ask<'saved' | 'cancelled' | 'failed'>('save', { name, text }),
    autostart: on => ask<boolean>('autostart', { on }),
    rememberNews: keys => tell('news', { keys }),
    signOutLocal: () => tell('signout'),
    listen: fn => { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
