import websocket from '@fastify/websocket';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import { z } from 'zod';
import { db } from '../../lib/db.js';
import { adminAppEnabled, courierAppEnabled } from '../../lib/features.js';
import { RateLimiter } from '../../lib/rate-limit.js';
import { requireAdminSession } from '../admin-auth/routes.js';
import { authenticateCourier, courierBearerToken } from '../courier/auth.js';
import { onLiveLocation, type LiveCourierPoint } from '../courier/live-location.js';
import { locationSchema } from '../courier/routes.js';
import { updateCourierLocation } from '../courier/runtime.js';

/**
 * Live courier positions over WebSocket. It only makes the same data faster: every app still polls and posts as before, so a broken socket,
 * an old app or a proxy without WebSocket loses nothing but smoothness.
 *   /api/v1/courier/live        the courier sends points (the same body as POST /courier/location)
 *   /api/v1/admin/courier-live  an administrator hears every courier the board shows
 * Credentials never stand in the address (addresses are logged). A customer's part is written and kept aside on the branch wip/customer-live-socket.
 */
export const LIVE_CLOSE = { UNAUTHENTICATED: 4401, TOO_MANY: 4429 } as const;

const IN_TRANSIT = ['ASSIGNED', 'PICKED_UP'] as const;
const MAX_WAITING_BYTES = 64 * 1024;

export interface LiveOptions {
  pingMs?: number;
  /** How often a session that is already open is looked at again. */
  recheckMs?: number;
  /** How often it is read who may be seen on the board. */
  scopeMs?: number;
  /** The shortest time between two points taken from one courier. */
  minPointMs?: number;
}

const wire = (p: LiveCourierPoint) => ({ lat: p.lat, lng: p.lng, heading: p.heading, at: new Date(p.updatedAtMs).toISOString() });

/** A slow phone misses old points instead of getting them late. */
function send(ws: WebSocket, body: unknown): void {
  if (ws.readyState === ws.OPEN && ws.bufferedAmount < MAX_WAITING_BYTES) ws.send(JSON.stringify(body));
}

export async function liveRoutes(app: FastifyInstance, o: LiveOptions = {}): Promise<void> {
  const pingMs = o.pingMs ?? 20_000;
  const recheckMs = o.recheckMs ?? 30_000;
  const scopeMs = o.scopeMs ?? 5_000;
  const minPointMs = o.minPointMs ?? 400;

  const limiter = new RateLimiter();
  limiter.startSweeper();
  const courierSockets = new Map<string, Set<WebSocket>>();
  const admins = new Set<WebSocket>();
  /** Couriers the administrator's board shows: on duty or with an order. An off-duty courier is never followed. */
  let visible = new Set<string>();
  let refreshing = false;

  const refreshVisible = async (): Promise<void> => {
    if (refreshing || !admins.size) return;
    refreshing = true;
    try {
      const rows = await db.courier.findMany({
        where: { isActive: true, OR: [{ isOnline: true }, { deliveries: { some: { status: { in: [...IN_TRANSIT] } } } }] },
        select: { id: true },
      });
      visible = new Set(rows.map(r => r.id));
    } finally { refreshing = false; }
  };

  const off = onLiveLocation((courierId, point) => {
    if (visible.has(courierId)) for (const ws of admins) send(ws, { id: courierId, ...wire(point) });
  });
  const scope = setInterval(() => { refreshVisible().catch(err => app.log.error({ err }, 'live: couriers not read')); }, scopeMs);
  scope.unref();
  app.addHook('onClose', async () => { off(); clearInterval(scope); limiter.stop(); });

  await app.register(websocket, {
    options: { maxPayload: 16 * 1024 },
    // Said goodbye first, cut after that: a phone that has gone away must not hold up a release.
    preClose(this: FastifyInstance, done: () => void) {
      const server = this.websocketServer;
      for (const ws of server.clients) ws.close(1001);
      setTimeout(() => { for (const ws of server.clients) ws.terminate(); server.close(() => done()); }, 300);
    },
  });

  const knock = async (request: FastifyRequest): Promise<void> => {
    const r = limiter.allow(`live:${request.ip}`, 120, 60_000); // many phones of one mobile operator share an address
    if (!r.allowed) throw Object.assign(new Error('TOO_MANY_REQUESTS'), { statusCode: 429 });
  };
  const notFound = (): Error => Object.assign(new Error('NOT_FOUND'), { statusCode: 404 });

  /** Pings, and runs [check] now and then; everything stops with the socket. */
  const keep = (ws: WebSocket, checks: Array<[number, () => Promise<void>]>): void => {
    let alive = true;
    ws.on('pong', () => { alive = true; });
    ws.on('error', () => ws.terminate());
    const timers = [setInterval(() => {
      if (!alive) { ws.terminate(); return; }
      alive = false;
      ws.ping();
    }, pingMs)];
    for (const [every, check] of checks) {
      let busy = false;
      timers.push(setInterval(() => {
        if (busy || ws.readyState !== ws.OPEN) return;
        busy = true;
        // The database may be away for a moment: the next look decides.
        check().catch(err => app.log.warn({ err }, 'live: check failed')).finally(() => { busy = false; });
      }, every));
    }
    ws.on('close', () => timers.forEach(clearInterval));
  };
  const parse = (data: unknown): unknown => { try { return JSON.parse(String(data)); } catch { return undefined; } };

  // ------------------------------------------------------------------ courier
  const courierIds = new WeakMap<FastifyRequest, string>();
  app.get('/courier/live', {
    websocket: true,
    preValidation: async request => {
      if (!courierAppEnabled()) throw notFound();
      await knock(request);
      const auth = await authenticateCourier(courierBearerToken(request.headers.authorization));
      if (!auth.ok) throw Object.assign(new Error('UNAUTHENTICATED'), { statusCode: 401 });
      courierIds.set(request, auth.courier.id);
    },
  }, (ws, request) => {
    const courierId = courierIds.get(request)!;
    const token = courierBearerToken(request.headers.authorization);
    const mine = courierSockets.get(courierId) ?? new Set<WebSocket>();
    courierSockets.set(courierId, mine.add(ws));
    if (mine.size > 3) mine.values().next().value?.close(LIVE_CLOSE.TOO_MANY); // a phone that reconnects leaves dead sockets behind
    ws.on('close', () => { mine.delete(ws); if (!mine.size && courierSockets.get(courierId) === mine) courierSockets.delete(courierId); });
    keep(ws, [[recheckMs, async () => { if (!courierAppEnabled() || !(await authenticateCourier(token)).ok) ws.close(LIVE_CLOSE.UNAUTHENTICATED); }]]);

    // One point at a time. Those that come meanwhile replace each other: only the newest place matters.
    let busy = false;
    let waiting: z.infer<typeof locationSchema> | null = null;
    let waitingSince = 0;
    let lastAt = 0;
    const work = async (): Promise<void> => {
      if (busy) return;
      busy = true;
      try {
        while (waiting && ws.readyState === ws.OPEN) {
          const pause = lastAt + minPointMs - Date.now();
          if (pause > 0) await new Promise(r => setTimeout(r, pause));
          const p: z.infer<typeof locationSchema> = waiting;
          const held = Date.now() - waitingSince;
          waiting = null;
          lastAt = Date.now();
          try {
            const r = await updateCourierLocation({ courierId, lat: p.lat, lng: p.lng, heading: p.heading ?? null, mock: p.mock, ageMs: p.ageMs === undefined ? undefined : p.ageMs + held, gpsOn: p.gpsOn });
            send(ws, { ok: true, ...r });
          } catch (err) {
            const bad = err instanceof Error && err.message === 'NUQTA_NOTOGRI';
            if (!bad) request.log.error({ err }, 'live: point not stored');
            send(ws, { ok: false, error: bad ? 'POINT_INVALID' : 'TRY_LATER' });
          }
        }
      } finally { busy = false; }
    };
    ws.on('message', data => {
      const p = locationSchema.safeParse(parse(data));
      if (!p.success) { send(ws, { ok: false, error: 'POINT_INVALID' }); return; }
      waiting = p.data;
      waitingSince = Date.now();
      void work();
    });
  });

  // ------------------------------------------------------------------ administrator
  app.get('/admin/courier-live', {
    websocket: true,
    preValidation: async request => {
      if (!adminAppEnabled()) throw notFound();
      await knock(request);
      await requireAdminSession(request);
    },
  }, (ws, request) => {
    admins.add(ws);
    ws.on('close', () => { admins.delete(ws); if (!admins.size) visible = new Set(); });
    refreshVisible().catch(err => request.log.error({ err }, 'live: couriers not read'));
    keep(ws, [[recheckMs, async () => {
      try { if (!adminAppEnabled()) throw notFound(); await requireAdminSession(request); }
      catch (err) { if ((err as { statusCode?: number }).statusCode) ws.close(LIVE_CLOSE.UNAUTHENTICATED); else throw err; }
    }]]);
  });
}
