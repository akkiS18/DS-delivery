import type { FastifyRequest } from 'fastify';
import { webAppOrigin } from '../../lib/web-origin.js';
import { GUEST_TOKEN_PREFIX, guestAuthEnabled, guestSessionDays } from './guest.js';

/**
 * The customer app opened in a plain browser (iPhone home screen, no Telegram, no APK). It is the same guest session as the APK's, but a web page has
 * no protected store, so the credential lives in a cookie that page scripts cannot read (HttpOnly) and never appears in a response body.
 *
 * Off unless WEB_APP_ORIGIN is set (e.g. https://ds.example.uz). That one origin is the only page the server accepts:
 *  - `X-DS-Web: 1` must be on every call: another site cannot add it without a CORS preflight, which this server never answers;
 *  - a call that changes something must also carry exactly this Origin;
 *  - `__Host-` + Secure + SameSite=Strict: the browser keeps the cookie on this host only and never sends it from another site.
 */
export const WEB_COOKIE = '__Host-ds_web';
export const WEB_HEADER = 'x-ds-web';
/** Label of a web session (GuestSession.installationId), for support and statistics; not a credential. */
export const WEB_INSTALL_PREFIX = 'web-';

export const webSignInEnabled = (env: NodeJS.ProcessEnv = process.env): boolean => guestAuthEnabled(env) && webAppOrigin(env) !== null;

/** Was the page itself asked for on the web app's address (and not on the Telegram / API one)? */
export function isWebAppHost(host: string | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  const origin = webAppOrigin(env);
  return origin !== null && host !== undefined && host.toLowerCase() === new URL(origin).host;
}

export const isWebCall = (request: FastifyRequest): boolean => request.headers[WEB_HEADER] === '1';

/** Reads never need an Origin (browsers leave it out of same-origin GETs); a wrong one is refused, and a change without the right one too. */
export function webOriginAllowed(request: FastifyRequest): boolean {
  const expected = webAppOrigin();
  if (!expected) return false;
  const sent = request.headers.origin;
  return request.method === 'GET' || request.method === 'HEAD' ? sent === undefined || sent === expected : sent === expected;
}

export function webTokenFromCookie(header: string | undefined): string | null {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === WEB_COOKIE) { const v = part.slice(at + 1).trim(); return v.startsWith(GUEST_TOKEN_PREFIX) ? v : null; }
  }
  return null;
}

const ATTRS = 'Path=/; Secure; HttpOnly; SameSite=Strict';
export const webCookie = (token: string): string => `${WEB_COOKIE}=${token}; Max-Age=${guestSessionDays() * 86_400}; ${ATTRS}`;
export const clearedWebCookie = (): string => `${WEB_COOKIE}=; Max-Age=0; ${ATTRS}`;
