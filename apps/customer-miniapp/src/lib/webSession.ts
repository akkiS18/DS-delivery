import { ApiError } from './apiError';
import { isAndroidApp } from './platform';
import { getInitData } from './telegram';

/**
 * The app in a plain browser: no Telegram, no APK (an iPhone's Safari or its home-screen icon). The server signs such a visitor in as a guest with an
 * HttpOnly cookie, so there is no credential here to keep or to lose: this file only makes sure the cookie exists. On any address other than the
 * web app's own the server refuses, and the "open in Telegram" screen shows as before.
 */
export const isWebApp = (): boolean => !isAndroidApp && !getInitData();

/** Says "I am the web app" on every call; another site cannot send it (web-session.ts on the server). */
export const WEB_HEADERS = { 'X-DS-Web': '1' } as const;

/** Not a credential: only "this browser was signed in before", so a returning customer's first screen needs no extra request. */
const FLAG = 'ds.web.v1';
const seen = (): boolean => { try { return window.localStorage.getItem(FLAG) === '1'; } catch { return false; } };
const mark = (on: boolean): void => { try { if (on) window.localStorage.setItem(FLAG, '1'); else window.localStorage.removeItem(FLAG); } catch { /* storage blocked: asked again next time */ } };

let round = 0;
let ready = false;
let inflight: Promise<number> | null = null;

async function start(): Promise<number> {
  let res: Response;
  try {
    res = await fetch('/api/v1/miniapp/guest/web-session', { method: 'POST', credentials: 'same-origin', headers: { ...WEB_HEADERS, 'Content-Type': 'application/json', Accept: 'application/json' }, body: '{}' });
  } catch { throw new ApiError(0, 'NETWORK'); }
  if (res.status === 403 || res.status === 404) throw new ApiError(401, 'NO_TELEGRAM'); // this address is not the web app's
  if (!res.ok) throw new ApiError(res.status, res.status === 429 ? 'TOO_MANY_REQUESTS' : `HTTP_${res.status}`);
  ready = true;
  mark(true);
  return ++round;
}
const once = (): Promise<number> => (inflight ??= start().finally(() => { inflight = null; }));

/** Resolves when the cookie should be there. The number names this sign-in, for renewWebSession(). Parallel callers share one request. */
export function ensureWebSession(): Promise<number> {
  if (!ready && seen()) ready = true;
  return ready ? Promise.resolve(round) : once();
}

/** The server refused the cookie of sign-in `bad` (expired, deleted). Several calls fail together: only the first one signs in again. */
export function renewWebSession(bad: number): Promise<number> {
  if (bad === round) { ready = false; mark(false); }
  return ensureWebSession();
}
