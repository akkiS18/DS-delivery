import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

export interface FcmServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export type FcmSendResult =
  | { status: 'SENT'; messageId?: string }
  | { status: 'UNREGISTERED'; error: string }
  | { status: 'FAILED'; error: string }
  | { status: 'DISABLED' };

const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

export function parseServiceAccount(raw: string): FcmServiceAccount {
  const parsed = JSON.parse(raw) as Partial<FcmServiceAccount> | null;
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof parsed.project_id !== 'string' || !parsed.project_id.trim() ||
    typeof parsed.client_email !== 'string' || !parsed.client_email.trim() ||
    typeof parsed.private_key !== 'string' || !parsed.private_key.includes('PRIVATE KEY')
  ) {
    throw new Error('FCM service account JSON is invalid');
  }
  return {
    project_id: parsed.project_id.trim(),
    client_email: parsed.client_email.trim(),
    private_key: parsed.private_key,
    ...(typeof parsed.token_uri === 'string' && parsed.token_uri.trim() ? { token_uri: parsed.token_uri.trim() } : {}),
  };
}

export function buildJwtAssertion(sa: FcmServiceAccount, nowSec = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: FCM_SCOPE,
    aud: sa.token_uri || DEFAULT_TOKEN_URI,
    iat: nowSec,
    exp: nowSec + 3600,
  }));
  const signingInput = `${header}.${payload}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(sa.private_key).toString('base64url');
  return `${signingInput}.${signature}`;
}

export function classifyFcmError(httpStatus: number, bodyText: string): 'UNREGISTERED' | 'TRANSIENT' | 'CONFIG' {
  if (httpStatus === 404 || /UNREGISTERED/i.test(bodyText)) return 'UNREGISTERED';
  if (httpStatus === 400 && /registration token is not a valid|invalid registration token/i.test(bodyText)) return 'UNREGISTERED';
  if (httpStatus === 401 || httpStatus === 403) return 'CONFIG';
  return 'TRANSIENT';
}

export function isFcmEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.FCM_ENABLED !== 'true') return false;
  return Boolean(env.FCM_SERVICE_ACCOUNT_JSON?.trim() || env.FCM_SERVICE_ACCOUNT_FILE?.trim());
}

export function createFcmClient(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch) {
  let cachedSa: FcmServiceAccount | null | undefined;
  let warnLogged = false;
  let accessToken: { value: string; expiresAtMs: number } | null = null;
  let inFlightToken: Promise<string> | null = null;

  function loadServiceAccount(): FcmServiceAccount | null {
    if (cachedSa !== undefined) return cachedSa;
    if (!isFcmEnabled(env)) {
      cachedSa = null;
      return null;
    }
    try {
      const inline = env.FCM_SERVICE_ACCOUNT_JSON?.trim();
      const raw = inline || readFileSync(env.FCM_SERVICE_ACCOUNT_FILE!.trim(), 'utf8');
      cachedSa = parseServiceAccount(raw);
      return cachedSa;
    } catch (err) {
      cachedSa = null;
      if (!warnLogged) {
        warnLogged = true;
        console.warn('[FCM] Disabled: unable to load service account:', err instanceof Error ? err.message : 'unknown');
      }
      return null;
    }
  }

  async function getAccessToken(sa: FcmServiceAccount): Promise<string> {
    const now = Date.now();
    if (accessToken && accessToken.expiresAtMs - 300_000 > now) {
      return accessToken.value;
    }
    if (inFlightToken) return inFlightToken;

    inFlightToken = (async () => {
      const assertion = buildJwtAssertion(sa, Math.floor(now / 1000));
      const res = await fetchImpl(sa.token_uri || DEFAULT_TOKEN_URI, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`OAUTH_HTTP_${res.status}:${text.slice(0, 160)}`);
      }
      const data = await res.json() as { access_token?: string; expires_in?: number };
      if (!data.access_token) throw new Error('OAUTH_MISSING_ACCESS_TOKEN');
      const ttlMs = Math.max(60, Number(data.expires_in ?? 3600)) * 1000;
      accessToken = { value: data.access_token, expiresAtMs: Date.now() + ttlMs };
      return accessToken.value;
    })();

    try {
      return await inFlightToken;
    } finally {
      inFlightToken = null;
    }
  }

  async function sendData(
    token: string,
    data: Record<string, string>,
    opts: { ttlSeconds?: number; collapseKey?: string } = {},
  ): Promise<FcmSendResult> {
    const sa = loadServiceAccount();
    if (!sa) return { status: 'DISABLED' };
    try {
      const bearer = await getAccessToken(sa);
      const ttl = Math.max(0, Math.min(86_400, opts.ttlSeconds ?? 300));
      const res = await fetchImpl(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${bearer}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token,
            android: {
              priority: 'HIGH',
              ttl: `${ttl}s`,
              ...(opts.collapseKey ? { collapse_key: opts.collapseKey } : {}),
            },
            data,
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const okBody = await res.json().catch(() => ({})) as { name?: string };
        return { status: 'SENT', ...(okBody.name ? { messageId: okBody.name } : {}) };
      }
      const errText = await res.text().catch(() => '');
      const kind = classifyFcmError(res.status, errText);
      if (kind === 'CONFIG') accessToken = null;
      if (kind === 'UNREGISTERED') return { status: 'UNREGISTERED', error: errText.slice(0, 200) };
      return { status: 'FAILED', error: `HTTP_${res.status}:${errText.slice(0, 200)}` };
    } catch (err) {
      return { status: 'FAILED', error: (err instanceof Error ? err.message : 'unknown').slice(0, 200) };
    }
  }

  return { sendData };
}

let defaultClient: ReturnType<typeof createFcmClient> | undefined;

export function sendFcmData(
  token: string,
  data: Record<string, string>,
  opts: { ttlSeconds?: number; collapseKey?: string } = {},
): Promise<FcmSendResult> {
  defaultClient ??= createFcmClient();
  return defaultClient.sendData(token, data, opts);
}
