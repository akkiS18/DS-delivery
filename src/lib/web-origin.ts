/** WEB_APP_ORIGIN: the address of the customer app in a plain browser (src/modules/miniapp/web-session.ts). Kept apart so the startup check needs no database. */
/** The configured origin in its canonical form, or null when missing or unusable. http is accepted for a local development host only. */
export function webAppOrigin(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.WEB_APP_ORIGIN?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) return null;
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) return null;
    return u.origin;
  } catch { return null; }
}
