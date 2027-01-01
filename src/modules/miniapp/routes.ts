import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { askRefund, customerActor, feedbackOptions, writeFeedback } from '../restaurant-chat/feedback.js';
import { chatThread, listChats, sendToChat } from '../restaurant-chat/service.js';
import { messageBody as chatBody, respondChat } from '../restaurant-chat/routes.js';
import { z } from 'zod';
import { db } from '../../lib/db.js';
import { RateLimiter } from '../../lib/rate-limit.js';
import { checkoutRequestSchema, customerCancelRequestSchema, quoteCheckout, quoteRequestSchema, replaceRequestSchema, toPlaceOrderInput } from '../orders/contract.js';
import { switchOrderToCash } from '../orders/cash.js';
import { cancelOffers, replaceUnpaidOrder } from '../orders/replace.js';
import { CUSTOMER_REASONS } from '../refunds/workflow.js';
import { cancelForShortage, keepRest, keepSchema, leaveTopUp, quoteChange, quoteSchema, ShortageError, sweepShortages } from '../order-shortage/service.js';
import { orderOfCheckoutKey, placeOrder } from '../orders/service.js';
import { confirmPrepared, declinePrepared, preparedForCustomer } from '../admin-new-order/service.js';
import type { PaymentEngineV3 } from '../payment/engine.js';
import { paymentMode } from '../payment/requisites.js';
import { androidAppVersions } from '../platform/app-version.js';
import { cancelUnpaidOrder, requestCancellation } from '../refunds/service.js';
import { readReceipt } from '../refunds/receipts.js';
import { advanceMockOrder } from '../restaurant-orders/auto.js';
import { actorLabel, customerWhere, type CustomerOwner } from '../../lib/customer-owner.js';
import { appTicketThread, countUnreadAppTickets, listAppTickets } from '../support/app.js';
import { addAppCustomerMessage } from '../support/conversation.js';
import { createAppTicket } from '../support/service.js';
import { RATING_REASONS, NOTE_MAX, rateOrder } from '../ratings/service.js';
import { restaurantReviews, syncOrderReview, writeReview } from '../ratings/reviews.js';
import { readRestaurantImage } from '../restaurant/image.js';
import { courierPhotoUrl, parsePhotoKind, readCourierPhoto } from '../courier/photos.js';
import { parseWidth } from '../images/variants.js';
import { sendImage } from '../images/serve.js';
import { bannerFeed, readBannerCutout, readBannerImage } from '../promotions/service.js';
import { readCategoryImage, readProductImage } from '../restaurant-catalog/images.js';
import { ReservationError, customerReservationView, listCustomerReservations, loadCustomerReservation, placeReservation, reservationSchema } from '../reservations/service.js';
import { initDataFromHeader, verifyInitData, type InitDataUser } from './auth.js';
import { AccountDeletionError, deleteCustomerAccount } from './account-deletion.js';
import { randomUUID } from 'node:crypto';
import { clearedWebCookie, isWebCall, webCookie, webOriginAllowed, webSignInEnabled, webTokenFromCookie, WEB_INSTALL_PREFIX } from './web-session.js';
import { createGuest, guestAuthEnabled, guestTokenFromHeader, installationIdSchemaRe, resolveGuestSession, revokeSession, saveGuestPushToken } from './guest.js';
import { cancelLink, completeLink, createLinkAttempt, LinkError, linkStatus } from './telegram-link.js';
import {
  addressInputSchema, addressUpdateSchema, createAddress, deleteAddress, ensureCustomer, getProfile, ownedAddress, phoneBodySchema,
  ProfileError, setDefaultAddress, setPhone, touchAddress, updateAddress,
} from './profile.js';
import { eligibleCompanyWhere } from '../taxi/assignment.js';
import { activeLandmarks } from '../landmarks/service.js';
import { homeFare } from './home-fare.js';
import { searchCatalog } from './search.js';
import { customerOrderView, listCustomerOrders, listRestaurants, listTaxiOptions, loadCustomerOrder, restaurantMenu } from './views.js';
import { notifyAdmins } from '../admin-platform/service.js';
import { escapeHtml } from '../legal/pages.js';

/** Who is calling. Exactly one credential type per request: `tma <initData>` (Telegram), `Bearer dsg_...` (Android guest session) or the web app's cookie
 *  (web-session.ts; also a guest). No fallback between them. */
export type Principal = { kind: 'telegram'; user: InitDataUser } | { kind: 'guest'; customerId: string; sessionId: string };

declare module 'fastify' {
  /** webToken: the web app's cookie credential, only when the caller signed in with it. */
  interface FastifyRequest { principal?: Principal; webToken?: string }
  interface FastifyContextConfig { public?: boolean }
}

const idParam = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const httpError = (statusCode: number, message: string): Error => Object.assign(new Error(message), { statusCode });

export interface MiniAppOptions {
  /** Defaults to process.env.BOT_TOKEN. The token is only used server-side to verify signatures; it is never sent to the browser. */
  botToken?: string | undefined;
  maxAgeSeconds?: number;
  limiter?: RateLimiter;
  now?: () => number;
}

/** True when the Mini App API should be served at all (MINIAPP_ENABLED=true). Off = every /miniapp route is a plain 404. */
export const miniAppEnabled = (env: NodeJS.ProcessEnv = process.env): boolean => env.MINIAPP_ENABLED?.trim().toLowerCase() === 'true';

/**
 * Authenticated customer API for the Telegram Mini App. Identity = the Telegram user inside VERIFIED initData
 * (`Authorization: tma <initData>`); no route accepts a customer id from the client. All business logic is the existing services
 * (placeOrder / validateCheckout / cancel / refunds / MOCK auto-advance) - this file only authenticates, authorizes and maps.
 */
export async function miniAppRoutes(app: FastifyInstance, engine: PaymentEngineV3, options: MiniAppOptions = {}): Promise<void> {
  const limiter = options.limiter ?? new RateLimiter(options.now);
  limiter.startSweeper();
  // Hour-long windows need their own limiter: the shared one forgets everything older than two minutes.
  const reviewLimiter = new RateLimiter(options.now);
  reviewLimiter.startSweeper(3_600_000);
  app.addHook('onClose', async () => { limiter.stop(); reviewLimiter.stop(); });
  const maxAge = options.maxAgeSeconds ?? Number(process.env.MINIAPP_AUTH_MAX_AGE_SECONDS ?? 86_400);

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!miniAppEnabled()) throw httpError(404, 'NOT_FOUND');
    // cheap per-IP guard first (covers unauthenticated floods), then the per-user limits below
    const ip = limiter.allow(`ip:${request.ip}`, Number(process.env.MINIAPP_IP_RATE_PER_MINUTE ?? 240), 60_000);
    if (!ip.allowed) { reply.header('Retry-After', String(ip.retryAfterSeconds)); throw httpError(429, 'TOO_MANY_REQUESTS'); }
  });

  const authFailed = (request: FastifyRequest, reply: FastifyReply, reason: string): never => {
    const bad = limiter.allow(`authfail:${request.ip}`, 20, 60_000);
    if (!bad.allowed) { reply.header('Retry-After', String(bad.retryAfterSeconds)); throw httpError(429, 'TOO_MANY_REQUESTS'); }
    // Same body for "missing", "bad signature", "expired", "revoked": no oracle for an attacker. The reason is logged, not returned.
    request.log.warn({ reason }, 'miniapp auth rejected');
    throw httpError(401, 'UNAUTHENTICATED');
  };

  app.addHook('preHandler', async (request, reply) => {
    if (request.routeOptions.config.public) return; // guest bootstrap: nothing to authenticate yet
    const header = request.headers.authorization;
    if (/^bearer\s/i.test(header ?? '')) {
      // Android guest session. A failed guest token never turns into anything else, and a failed Telegram header never falls back to a guest.
      if (!guestAuthEnabled()) throw httpError(404, 'NOT_FOUND');
      const token = guestTokenFromHeader(header);
      const session = token ? await resolveGuestSession(token) : null;
      if (!session) return authFailed(request, reply, token ? 'GUEST_SESSION_INVALID' : 'GUEST_TOKEN_MALFORMED');
      request.principal = { kind: 'guest', ...session };
    } else if (header === undefined && isWebCall(request)) {
      // The web app: the same guest session, carried by its cookie and only from its own page.
      if (!webSignInEnabled()) throw httpError(404, 'NOT_FOUND');
      if (!webOriginAllowed(request)) throw httpError(403, 'BAD_ORIGIN');
      const token = webTokenFromCookie(request.headers.cookie);
      const session = token ? await resolveGuestSession(token) : null;
      if (!token || !session) return authFailed(request, reply, token ? 'WEB_SESSION_INVALID' : 'WEB_COOKIE_MISSING');
      request.principal = { kind: 'guest', ...session };
      request.webToken = token;
    } else {
      const botToken = options.botToken ?? process.env.BOT_TOKEN?.trim();
      if (!botToken) throw httpError(503, 'MINIAPP_NOT_CONFIGURED');
      const raw = initDataFromHeader(header);
      const result = raw ? verifyInitData(raw, botToken, { maxAgeSeconds: maxAge, ...(options.now ? { nowSeconds: Math.floor(options.now() / 1000) } : {}) }) : null;
      if (!result || !result.ok) return authFailed(request, reply, result ? result.reason : 'MISSING');
      request.principal = { kind: 'telegram', user: result.user };
    }
    const user = limiter.allow(`user:${rateId(request)}`, Number(process.env.MINIAPP_USER_RATE_PER_MINUTE ?? 120), 60_000);
    if (!user.allowed) { reply.header('Retry-After', String(user.retryAfterSeconds)); throw httpError(429, 'TOO_MANY_REQUESTS'); }
  });

  const rateId = (request: FastifyRequest): string => { const p = request.principal!; return p.kind === 'telegram' ? p.user.id : `g${p.customerId}`; };
  const owner = (request: FastifyRequest): CustomerOwner => { const p = request.principal!; return p.kind === 'telegram' ? p.user.id : { customerId: p.customerId }; };
  const audit = (request: FastifyRequest): string => actorLabel(owner(request));
  const strict = (request: FastifyRequest, bucket: string, max: number, windowMs = 60_000): void => {
    const r = limiter.allow(`${bucket}:${rateId(request)}`, max, windowMs);
    if (!r.allowed) throw httpError(429, 'TOO_MANY_REQUESTS');
  };
  const displayName = (u: InitDataUser): string | null => [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username;
  const callerName = (request: FastifyRequest): string | null => { const p = request.principal!; return p.kind === 'telegram' ? displayName(p.user) : null; };
  const ownedView = async (request: FastifyRequest, orderId: string) => {
    const order = await loadCustomerOrder(owner(request), orderId);
    return order ? customerOrderView(order) : null;
  };
  const guestOnly = (request: FastifyRequest): { customerId: string; sessionId: string } => {
    const p = request.principal!;
    if (p.kind !== 'guest') throw httpError(403, 'GUEST_ONLY');
    return p;
  };
  const linkErrors = (err: unknown): never => {
    if (err instanceof LinkError) throw httpError(err.statusCode, err.message);
    throw err;
  };

  /** The caller's Customer row, created on first write for a Telegram user; a guest's row already exists (made at bootstrap). */
  const customerRow = async (request: FastifyRequest) => {
    const p = request.principal!;
    return p.kind === 'telegram' ? ensureCustomer(p.user.id, displayName(p.user)) : db.customer.findUniqueOrThrow({ where: { id: p.customerId } });
  };

  // ------------------------------------------------------------------ guest bootstrap (Android)
  app.post('/guest/session', { config: { public: true } }, async (request, reply) => {
    if (!guestAuthEnabled()) throw httpError(404, 'NOT_FOUND');
    const ip = limiter.allow(`guestboot:${request.ip}`, Number(process.env.GUEST_BOOTSTRAP_PER_IP_HOUR ?? 20), 3_600_000);
    if (!ip.allowed) { reply.header('Retry-After', String(ip.retryAfterSeconds)); throw httpError(429, 'TOO_MANY_REQUESTS'); }
    const body = z.object({ installationId: z.string().regex(installationIdSchemaRe).optional() }).strict().parse(request.body ?? {});
    if (body.installationId) {
      const inst = limiter.allow(`guestinst:${body.installationId}`, 5, 3_600_000);
      if (!inst.allowed) throw httpError(429, 'TOO_MANY_REQUESTS');
    }
    const g = await createGuest(body.installationId ?? null);
    return reply.code(201).send({ token: g.token, expiresAt: g.expiresAt.toISOString() });
  });

  // The web app (WEB_APP_ORIGIN): makes a guest and puts the credential into an HttpOnly cookie, never into the body. A browser that already has a live
  // session keeps it (200), so asking twice cannot lose anybody's orders. A phone network puts many customers behind one address: its own, wider limit.
  app.post('/guest/web-session', { config: { public: true } }, async (request, reply) => {
    if (!webSignInEnabled()) throw httpError(404, 'NOT_FOUND');
    if (!isWebCall(request) || !webOriginAllowed(request)) throw httpError(403, 'BAD_ORIGIN');
    z.object({}).strict().parse(request.body ?? {});
    const current = webTokenFromCookie(request.headers.cookie);
    if (current && await resolveGuestSession(current)) return reply.header('Set-Cookie', webCookie(current)).send({ created: false });
    const ip = reviewLimiter.allow(`webboot:${request.ip}`, Number(process.env.WEB_GUEST_PER_IP_HOUR ?? 200), 3_600_000);
    if (!ip.allowed) { reply.header('Retry-After', String(ip.retryAfterSeconds)); throw httpError(429, 'TOO_MANY_REQUESTS'); }
    const g = await createGuest(`${WEB_INSTALL_PREFIX}${randomUUID()}`);
    return reply.code(201).header('Set-Cookie', webCookie(g.token)).send({ created: true });
  });

  app.delete('/guest/session', async (request, reply) => {
    await revokeSession(guestOnly(request).sessionId, 'LOGOUT');
    if (request.webToken) reply.header('Set-Cookie', clearedWebCookie());
    return reply.code(204).send();
  });

  // This phone's FCM token (customer APK only).
  app.put('/me/push-token', async (request, reply) => {
    const { sessionId } = guestOnly(request);
    strict(request, 'pushtoken', 10);
    const { token } = z.object({ token: z.string().trim().min(20).max(4096) }).strict().parse(request.body);
    await saveGuestPushToken(sessionId, token);
    return reply.code(204).send();
  });

  // ------------------------------------------------------------------ config & profile
  app.get('/config', async () => {
    const mode = paymentMode();
    // androidApp: the Play versions the customer APK compares itself with (update strip / forced update); null until /appversion sets them.
    return { paymentMode: mode, mockPaymentAvailable: mode === 'MOCK' && process.env.NODE_ENV !== 'production', currency: 'UZS', androidApp: await androidAppVersions() };
  });

  app.get('/me', async (request, reply) => {
    if (request.webToken) reply.header('Set-Cookie', webCookie(request.webToken)); // every start of the web app moves the cookie's end, like the session's own
    return getProfile(owner(request));
  });

  app.put('/me/phone', async request => {
    strict(request, 'profile', 30);
    const customer = await customerRow(request);
    return setPhone(customer.id, phoneBodySchema.parse(request.body).phone);
  });

  app.get('/me/addresses', async request => (await getProfile(owner(request))).addresses);

  app.post('/me/addresses', async (request, reply) => {
    strict(request, 'profile', 30);
    const customer = await customerRow(request);
    return reply.code(201).send(await createAddress(customer.id, addressInputSchema.parse(request.body)));
  });

  const customerId = async (request: FastifyRequest): Promise<string> => {
    const p = request.principal!;
    if (p.kind === 'guest') return p.customerId;
    const c = await db.customer.findUnique({ where: { telegramUserId: p.user.id }, select: { id: true } });
    if (!c) throw httpError(404, 'NOT_FOUND');
    return c.id;
  };

  app.put<{ Params: { id: string } }>('/me/addresses/:id', async request => {
    strict(request, 'profile', 30);
    return updateAddress(await customerId(request), idParam.parse(request.params.id), addressUpdateSchema.parse(request.body));
  });
  app.post<{ Params: { id: string } }>('/me/addresses/:id/default', async request => {
    strict(request, 'profile', 30);
    return setDefaultAddress(await customerId(request), idParam.parse(request.params.id));
  });
  app.delete<{ Params: { id: string } }>('/me/addresses/:id', async (request, reply) => {
    strict(request, 'profile', 30);
    await deleteAddress(await customerId(request), idParam.parse(request.params.id));
    return reply.code(204).send();
  });

  // Account deletion (Google Play policy): erases the person's data, keeps accounting rows (account-deletion.ts). 409 while an order / booking / refund is still open.
  app.delete('/me', async (request, reply) => {
    strict(request, 'account-delete', 3, 3_600_000);
    const p = request.principal!;
    const id = p.kind === 'guest' ? p.customerId : (await db.customer.findUnique({ where: { telegramUserId: p.user.id }, select: { id: true } }))?.id;
    if (!id) return reply.code(204).send(); // a Telegram user with no row has nothing stored
    try {
      const done = await deleteCustomerAccount(id, `customer:${id}`);
      if (request.webToken) reply.header('Set-Cookie', clearedWebCookie());
      return reply.send({ deleted: true, result: done.result });
    } catch (err) {
      if (err instanceof AccountDeletionError) throw httpError(err.statusCode, err.code);
      throw err;
    }
  });

  // ------------------------------------------------------------------ optional Telegram link (guest sessions only)
  app.post('/me/telegram-link', async request => {
    const g = guestOnly(request);
    strict(request, 'linkstart', 5, 10 * 60_000);
    return createLinkAttempt(g).catch(linkErrors);
  });
  app.get<{ Params: { id: string } }>('/me/telegram-link/:id', async request => {
    const g = guestOnly(request);
    strict(request, 'linkpoll', 40); // bounded polling: the app asks every few seconds
    return linkStatus(g, idParam.parse(request.params.id)).catch(linkErrors);
  });
  app.post<{ Params: { id: string } }>('/me/telegram-link/:id/confirm', async (request, reply) => {
    const g = guestOnly(request);
    strict(request, 'linkconfirm', 10);
    const r = await completeLink(g, idParam.parse(request.params.id)).catch(linkErrors);
    if (r.result === 'ALREADY_COMPLETED') return { status: 'COMPLETED', merged: null, session: null };
    if (request.webToken) { // the rotated credential goes back into the cookie; the page never sees it
      reply.header('Set-Cookie', webCookie(r.session.token));
      return { status: 'COMPLETED', merged: r.merged, summary: r.summary, session: null };
    }
    return { status: 'COMPLETED', merged: r.merged, summary: r.summary, session: { token: r.session.token, expiresAt: r.session.expiresAt.toISOString() } };
  });
  app.post<{ Params: { id: string } }>('/me/telegram-link/:id/cancel', async request => {
    const g = guestOnly(request);
    strict(request, 'linkcancel', 20);
    return cancelLink(g, idParam.parse(request.params.id)).catch(linkErrors);
  });

  // ------------------------------------------------------------------ catalog & quote
  // Landmarks for the address map (active ones; names and points are not secret, the list is short).
  app.get('/landmarks', async () => ({ landmarks: (await activeLandmarks()).map(l => ({ id: l.id, name: l.name, kind: l.kind, lat: l.lat, lng: l.lng })) }));
  app.get('/restaurants', async request => ({ restaurants: await listRestaurants(z.object({ q: z.string().trim().max(60).optional() }).parse(request.query).q) }));
  // Search over restaurants and dishes (names; Latin or Cyrillic; tolerant of typing mistakes). Cheap by design (in-memory index), still rate limited per customer.
  app.get('/search', async request => {
    strict(request, 'search', 90);
    const { q } = z.object({ q: z.string().trim().max(60).default('') }).strict().parse(request.query);
    return searchCatalog(q);
  });
  // The restaurant's photo. Public on purpose (an <img> cannot send the auth header; it is a marketing picture): the id is not secret and the
  // URL carries ?v=<version>, so the answer is cached hard and a replaced photo shows up at once.
  app.get<{ Params: { id: string } }>('/restaurants/:id/image', { config: { public: true } }, async (request, reply) => {
    const q = request.query as { w?: unknown; slot?: unknown } | undefined;
    const img = await readRestaurantImage(idParam.parse(request.params.id), parseWidth(q?.w), q?.slot === 'cover' ? 'cover' : null);
    if (!img) throw httpError(404, 'NOT_FOUND');
    return sendImage(request, reply, img);
  });
  // A dish photo. Public for the same reason as the restaurant's: an <img> cannot send the auth header, and the URL carries ?v=<version>.
  app.get<{ Params: { id: string } }>('/products/:id/image', { config: { public: true } }, async (request, reply) => {
    const img = await readProductImage(idParam.parse(request.params.id));
    if (!img) throw httpError(404, 'NOT_FOUND');
    return sendImage(request, reply, img);
  });
  // A category photo (the customer menu opens on a grid of categories). Public for the same reason as the dish photo.
  app.get<{ Params: { id: string } }>('/categories/:id/image', { config: { public: true } }, async (request, reply) => {
    const img = await readCategoryImage(idParam.parse(request.params.id));
    if (!img) throw httpError(404, 'NOT_FOUND');
    return sendImage(request, reply, img);
  });
  // The home carousel (news and offers). The picture route is public for the same reason as the other photos.
  app.get('/banners', async () => bannerFeed());
  app.get<{ Params: { id: string } }>('/banners/:id/image', { config: { public: true } }, async (request, reply) => {
    const img = await readBannerImage(idParam.parse(request.params.id));
    if (!img) throw httpError(404, 'NOT_FOUND');
    return sendImage(request, reply, img);
  });
  // The see-through dish of a bubble slide: sent as stored (a JPEG copy for `?w=` would lose the transparency).
  app.get<{ Params: { id: string } }>('/banners/:id/cutout', { config: { public: true } }, async (request, reply) => {
    const img = await readBannerCutout(idParam.parse(request.params.id));
    if (!img) throw httpError(404, 'NOT_FOUND');
    if (request.headers['if-none-match'] === `"${img.sha256}"`) return reply.code(304).send();
    return reply.header('Content-Type', img.mime).header('X-Content-Type-Options', 'nosniff').header('ETag', `"${img.sha256}"`).header('Cache-Control', 'public, max-age=31536000, immutable').send(img.data);
  });
  // Courier profile & vehicle photo (compressed WebP, immutable per ?v=<version>).
  app.get<{ Params: { id: string; kind: string } }>('/couriers/:id/photo/:kind', { config: { public: true } }, async (request, reply) => {
    const kind = parsePhotoKind(request.params.kind);
    if (!kind) throw httpError(404, 'NOT_FOUND');
    const img = await readCourierPhoto(idParam.parse(request.params.id), kind);
    if (!img) throw httpError(404, 'NOT_FOUND');
    return sendImage(request, reply, img);
  });
  app.get<{ Params: { id: string } }>('/restaurants/:id/menu', async request => {
    const menu = await restaurantMenu(idParam.parse(request.params.id));
    if (!menu) throw httpError(404, 'NOT_FOUND');
    return menu;
  });
  // Public reviews (owner 2026-12-22): everybody reads them, any signed-in app user writes one per restaurant.
  const tellAdmins = (restaurantName: string, stars: number, note: string): void => {
    void notifyAdmins(`💬 <b>Yangi sharh</b>: ${escapeHtml(restaurantName)} — ${'⭐'.repeat(stars)}\n«${escapeHtml(note)}»\n\nNomaqbul bo‘lsa, /ratings orqali yashiring.`);
  };
  app.get<{ Params: { id: string } }>('/restaurants/:id/reviews', async request => {
    const { cursor } = z.object({ cursor: idParam.optional() }).parse(request.query);
    const me = await db.customer.findFirst({ where: { ...customerWhere(owner(request)), deletedAt: null }, select: { id: true } });
    const r = await restaurantReviews(idParam.parse(request.params.id), me?.id ?? null, cursor);
    if (!r) throw httpError(404, 'NOT_FOUND');
    return r;
  });
  app.put<{ Params: { id: string } }>('/restaurants/:id/review', async request => {
    const id = idParam.parse(request.params.id);
    const body = ratingBody.parse(request.body);
    // Phones of one mobile operator share addresses, so the address limit is loose; the real brake is one review per customer per restaurant.
    if (!reviewLimiter.allow(`user:${rateId(request)}`, 15, 3_600_000).allowed || !reviewLimiter.allow(`ip:${request.ip}`, 40, 3_600_000).allowed) throw httpError(429, 'TOO_MANY_REQUESTS');
    const customer = await customerRow(request);
    const r = await writeReview({ customerId: customer.id, idOrSlug: id, stars: body.stars, reasons: body.reasons ?? [], note: body.note });
    if (r.result === 'NOT_FOUND') throw httpError(404, 'NOT_FOUND');
    if (r.result === 'BLOCKED') throw httpError(403, 'SHARH_MUMKIN_EMAS');
    if (r.newText) tellAdmins(r.restaurantName, body.stars, body.note!.trim());
    return restaurantReviews(id, customer.id);
  });
  // The taxi services the customer can choose between at checkout (names only).
  app.get('/taxi-companies', async () => ({ companies: await listTaxiOptions() }));
  // The courier price for the home banner, to the caller's own saved default address (never a point from the request).
  app.get('/home-fare', async request => {
    strict(request, 'homefare', 30);
    const p = await getProfile(owner(request));
    return { fare: await homeFare(p.addresses.find(a => a.isDefault) ?? null) };
  });
  app.post('/quote', async request => {
    strict(request, 'quote', 60);
    return quoteCheckout(quoteRequestSchema.parse(request.body), { isTest: paymentMode() === 'MOCK' });
  });

  // ------------------------------------------------------------------ orders
  app.post('/orders', async (request, reply) => {
    strict(request, 'order', Number(process.env.MINIAPP_ORDER_RATE_PER_MINUTE ?? 10)); // creating orders is the expensive, abusable action
    const body = checkoutRequestSchema.parse(request.body);
    const customer = await customerRow(request);

    // A retry of the same checkoutKey (double tap, lost response) returns the first order untouched.
    const existing = await orderOfCheckoutKey(body.checkoutKey);
    if (existing) {
      if (existing.customerId !== customer.id) throw httpError(409, 'CHECKOUT_KEY_BEGONA');
      const view = await ownedView(request, existing.id);
      return reply.code(200).send({ order: view, replayed: true });
    }

    // A chosen taxi service must be one that can be booked now; an unknown, inactive or unreachable id looks the same.
    if (body.taxiCompanyId && !(await db.taxiCompany.findFirst({ where: { id: body.taxiCompanyId, ...eligibleCompanyWhere() }, select: { id: true } }))) {
      throw httpError(409, 'TAKSI_XIZMATI_MAVJUD_EMAS');
    }

    const phone = body.phone ?? customer.phone;
    if (!phone) throw httpError(400, 'PHONE_REQUIRED');
    // Pickup ("O‘zim olib ketaman"): the customer gives no address; the order stores a fixed label (orders/pickup.ts).
    const pickup = body.deliveryPreference === 'PICKUP';
    let addressText: string | undefined; let lat: number | null = null; let lng: number | null = null;
    if (pickup) {
      // nothing to resolve
    } else if (body.addressId) {
      const a = await ownedAddress(customer.id, body.addressId); // another customer's address id is "not found"
      addressText = a.addressText; lat = a.lat; lng = a.lng;
    } else {
      addressText = body.address!.addressText; lat = body.address!.lat ?? null; lng = body.address!.lng ?? null;
    }

    const placed = await placeOrder(engine, toPlaceOrderInput(owner(request), callerName(request) ?? undefined, { phone, addressText, lat, lng }, body, paymentMode()));
    if (!placed) throw httpError(500, 'ORDER_NOT_CREATED');

    // Remember what the customer entered, only after the order exists (a refused checkout stores nothing).
    if (body.phone && body.phone !== customer.phone) await setPhone(customer.id, body.phone);
    if (body.addressId) await touchAddress(customer.id, body.addressId);
    else if (body.address?.save && addressText !== undefined) {
      await createAddress(customer.id, { ...(body.address.label ? { label: body.address.label } : {}), addressText, ...(lat !== null ? { lat, lng: lng! } : {}) }).catch(err => {
        if (!(err instanceof ProfileError)) throw err; // the address limit must not fail an order that already exists
      });
    }
    return reply.code(201).send({ order: await ownedView(request, placed.id), replayed: false });
  });

  // An order an administrator put together after a phone call: the customer agrees here (or under the bot's message). Only then does the order exist.
  const preparedOwner = (request: FastifyRequest) => { const o = owner(request); return typeof o === 'string' ? { telegramUserId: o } : o; };
  app.get('/prepared-orders', async request => ({ prepared: await preparedForCustomer(preparedOwner(request)) }));
  app.post<{ Params: { id: string } }>('/prepared-orders/:id/confirm', async request => {
    strict(request, 'order', Number(process.env.MINIAPP_ORDER_RATE_PER_MINUTE ?? 10));
    const made = await confirmPrepared(engine, preparedOwner(request), idParam.parse(request.params.id));
    if (!made) throw httpError(404, 'NOT_FOUND');
    return { order: await ownedView(request, made.orderId) };
  });
  app.post<{ Params: { id: string } }>('/prepared-orders/:id/decline', async request => {
    const r = await declinePrepared(preparedOwner(request), idParam.parse(request.params.id));
    if (!r) throw httpError(404, 'NOT_FOUND');
    if (r === 'STALE') throw httpError(409, 'TAYYOR_BUYURTMA_ESKIRGAN');
    return { ok: true };
  });

  // ------------------------------------------------------------------ table reservations (a deposit paid to the restaurant's card)
  const reservationErrors = (err: unknown): never => {
    if (err instanceof ReservationError) throw httpError(err.statusCode, err.message);
    throw err;
  };
  app.post('/reservations', async (request, reply) => {
    strict(request, 'reservation', Number(process.env.MINIAPP_RESERVATION_RATE_PER_MINUTE ?? 6));
    const body = reservationSchema.parse(request.body);
    const customer = await customerRow(request);
    try {
      const placed = await placeReservation(engine, customer, body, paymentMode());
      if (body.phone && body.phone !== customer.phone) await setPhone(customer.id, body.phone);
      return reply.code(placed.replayed ? 200 : 201).send({ reservation: customerReservationView(placed.reservation), replayed: placed.replayed });
    } catch (err) { return reservationErrors(err); }
  });
  app.get('/reservations', async request => ({ reservations: await listCustomerReservations((await customerRow(request)).id) }));
  app.get<{ Params: { id: string } }>('/reservations/:id', async request => {
    const row = await loadCustomerReservation((await customerRow(request)).id, idParam.parse(request.params.id));
    if (!row) throw httpError(404, 'NOT_FOUND'); // another customer's reservation looks exactly like a missing one
    return { reservation: customerReservationView(row) };
  });

  app.get('/orders', async request => ({ orders: await listCustomerOrders(owner(request)) }));

  app.get<{ Params: { id: string } }>('/orders/:id', async request => {
    const view = await ownedView(request, idParam.parse(request.params.id));
    if (!view) throw httpError(404, 'NOT_FOUND');
    return { order: view };
  });

  // The bank-receipt photo the restaurant attached to a sent refund, for the order's OWN customer only (foreign and unknown ids look the same).
  // Returned as base64 JSON so the Mini App and the native app can show it without any binary or header-authenticated image loading.
  app.get<{ Params: { id: string } }>('/orders/:id/refund/receipt', async request => {
    strict(request, 'receipt', 20);
    const id = idParam.parse(request.params.id);
    const order = await loadCustomerOrder(owner(request), id);
    if (!order) throw httpError(404, 'NOT_FOUND');
    const refund = await db.refundRequest.findFirst({
      where: { orderId: order.id, receiptKey: { not: null }, status: { in: ['SENT', 'CONFIRMED', 'DISPUTED'] } },
      orderBy: { number: 'desc' }, select: { receiptKey: true, receiptMime: true, sentAt: true },
    });
    const bytes = refund?.receiptKey ? await readReceipt(refund.receiptKey) : null;
    if (!refund || !bytes) throw httpError(404, 'NOT_FOUND');
    return { mime: refund.receiptMime, dataBase64: bytes.toString('base64'), sentAt: refund.sentAt?.toISOString() ?? null };
  });

  app.post<{ Params: { id: string } }>('/orders/:id/cancel', async request => {
    strict(request, 'cancel', 10);
    const id = idParam.parse(request.params.id);
    const body = customerCancelRequestSchema.parse(request.body ?? {}); // a reason code and the customer's own words: no bank data is ever accepted
    const order = await loadCustomerOrder(owner(request), id);
    if (!order) throw httpError(404, 'NOT_FOUND');
    const view = customerOrderView(order);
    if (view.shortage?.state === 'ASKED') await shortageStep(() => cancelForShortage(id, answerer(request)));
    else if (view.cancel.kind === 'UNPAID') {
      const r = await cancelUnpaidOrder(engine, { telegramUserId: audit(request), orderId: id, reasonCode: body.reasonCode, note: body.note, ...(request.principal!.kind === 'guest' ? { customerId: await customerId(request) } : {}) });
      if (r.result === 'NOT_FOUND') throw httpError(404, 'NOT_FOUND');
      if (r.result !== 'CANCELLED') throw httpError(409, 'NOT_CANCELLABLE');
    } else if (view.cancel.kind === 'REFUND_REQUEST') {
      // The money may arrive while the "why?" sheet is open: a reason that only an unpaid order knows becomes OTHER.
      const reasonCode = CUSTOMER_REASONS.find(c => c === body.reasonCode) ?? 'OTHER';
      const r = await requestCancellation({ actorType: 'CUSTOMER', actorTelegramId: audit(request), orderId: id, reasonCode, ...(body.note ? { note: body.note } : {}), ...(request.principal!.kind === 'guest' ? { customerId: await customerId(request) } : {}) });
      if (r.result === 'NOT_FOUND') throw httpError(404, 'NOT_FOUND');
      if (!['REQUESTED', 'ALREADY_REQUESTED'].includes(r.result)) throw httpError(409, 'NOT_CANCELLABLE');
    } else if (view.status === 'CANCELLED' || view.status === 'CUSTOMER_CANCELLED') {
      // idempotent: cancelling an already cancelled order just returns it
    } else {
      throw httpError(409, 'NOT_CANCELLABLE');
    }
    return { order: await ownedView(request, id) };
  });

  // What can be offered instead of cancelling (asked once, when the "Nega bekor qilyapsiz?" sheet opens).
  app.get<{ Params: { id: string } }>('/orders/:id/cancel-offers', async request => {
    const offers = await cancelOffers(owner(request), idParam.parse(request.params.id));
    if (!offers) throw httpError(404, 'NOT_FOUND');
    return offers;
  });
  // "Naqd to‘layman" / "O‘zim olib ketaman": the unpaid order is closed and the same dishes are ordered again, in one transaction. Returns the NEW order. Idempotent.
  app.post<{ Params: { id: string } }>('/orders/:id/replace', async request => {
    strict(request, 'order', Number(process.env.MINIAPP_ORDER_RATE_PER_MINUTE ?? 10)); // it creates an order: the same limit as a checkout
    const id = idParam.parse(request.params.id);
    const { to } = replaceRequestSchema.parse(request.body);
    const newId = await replaceUnpaidOrder(engine, { owner: owner(request), actorLabel: audit(request), orderId: id, to });
    if (!newId) throw httpError(404, 'NOT_FOUND');
    return { order: await ownedView(request, newId) };
  });

  // ------------------------------------------------------------------ "a dish ran out": change the order, pay the difference, or cancel
  const answerer = (request: FastifyRequest) => ({ kind: 'CUSTOMER' as const, owner: owner(request), label: audit(request) });
  const shortageStep = async <T>(run: () => Promise<T>): Promise<T> => {
    try { return await run(); }
    catch (err) { if (err instanceof ShortageError) throw Object.assign(httpError(err.statusCode, err.message), { details: err.details }); throw err; }
  };
  app.post<{ Params: { id: string } }>('/orders/:id/shortage/quote', async request => {
    strict(request, 'shortagequote', 60);
    const id = idParam.parse(request.params.id);
    const change = quoteSchema.parse(request.body ?? {});
    return shortageStep(() => quoteChange(id, answerer(request), change));
  });
  app.post<{ Params: { id: string } }>('/orders/:id/shortage/keep', async request => {
    strict(request, 'shortage', 20);
    const id = idParam.parse(request.params.id);
    const input = keepSchema.parse(request.body);
    await shortageStep(() => keepRest(engine, id, answerer(request), input));
    return { order: await ownedView(request, id) };
  });
  app.post<{ Params: { id: string } }>('/orders/:id/shortage/back', async request => {
    strict(request, 'shortage', 20);
    const id = idParam.parse(request.params.id);
    await shortageStep(() => leaveTopUp(engine, id, answerer(request)));
    return { order: await ownedView(request, id) };
  });
  app.post<{ Params: { id: string } }>('/orders/:id/shortage/cancel', async request => {
    strict(request, 'cancel', 10);
    const id = idParam.parse(request.params.id);
    await shortageStep(() => cancelForShortage(id, answerer(request)));
    return { order: await ownedView(request, id) };
  });

  // "No free card, pay in cash": converts the customer's still-QUEUED card payment into a cash order for the restaurant to accept. Idempotent.
  app.post<{ Params: { id: string } }>('/orders/:id/pay-cash', async request => {
    strict(request, 'paycash', 10);
    const id = idParam.parse(request.params.id);
    const r = await switchOrderToCash(engine, { telegramUserId: audit(request), orderId: id, ...(request.principal!.kind === 'guest' ? { customerId: await customerId(request) } : {}) });
    if (r === 'NOT_FOUND') throw httpError(404, 'NOT_FOUND');
    if (r === 'CASH_OFF') throw httpError(409, 'NAQD_TOLOV_YOPIQ');
    if (r === 'TOO_LARGE') throw httpError(409, 'NAQD_SUMMA_JUDA_KATTA');
    if (r === 'LIMIT') throw httpError(429, 'KOP_NAQD_BUYURTMA');
    if (r === 'NOT_ALLOWED') throw httpError(409, 'NAQD_MUMKIN_EMAS');
    return { order: await ownedView(request, id) };
  });

  // ------------------------------------------------------------------ support chat (customer side; admins answer in Telegram)
  const ticketBody = z.object({ message: z.string().trim().min(5).max(1000) }).strict();
  const messageBody = z.object({ text: z.string().trim().min(1).max(1000), clientKey: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/) }).strict();

  app.get('/support', async request => {
    strict(request, 'support', 60);
    return { tickets: await listAppTickets(await customerId(request)) };
  });
  // What the customer wrote to restaurants about the food (docs/PLAN_FEEDBACK.md). Its own list: an app that does not know it keeps the old screens.
  app.get('/feedback', async request => {
    strict(request, 'support', 60);
    const id = await customerId(request);
    const [chats, options] = await Promise.all([listChats({ as: 'CUSTOMER', customerId: id }), feedbackOptions(id)]);
    return { chats, options };
  });
  app.post('/feedback', async (request, reply) => {
    strict(request, 'supportnew', 10, 3_600_000);
    const b = chatBody.extend({ orderId: idParam.optional(), restaurantId: idParam.optional() }).strict().refine(x => (x.orderId === undefined) !== (x.restaurantId === undefined)).parse(request.body);
    const id = (await customerRow(request)).id;
    return respondChat(reply, await writeFeedback(id, b.orderId ? { orderId: b.orderId } : { restaurantId: b.restaurantId! }, { text: b.text, clientKey: b.clientKey }));
  });
  app.get<{ Params: { id: string } }>('/feedback/:id', async request => {
    strict(request, 'support', 60);
    const thread = await chatThread({ as: 'CUSTOMER', customerId: await customerId(request) }, idParam.parse(request.params.id));
    if (!thread) throw httpError(404, 'NOT_FOUND');
    return thread;
  });
  app.post<{ Params: { id: string } }>('/feedback/:id/messages', async (request, reply) => {
    strict(request, 'supportmsg', 20);
    const b = chatBody.parse(request.body);
    const id = await customerId(request);
    return respondChat(reply, await sendToChat({ as: 'CUSTOMER', customerId: id }, idParam.parse(request.params.id), { sender: 'CUSTOMER', actorId: customerActor(id), text: b.text, clientKey: b.clientKey }));
  });
  // "Pulni qaytarishni so'rash": money questions go to DS with a copy of the conversation.
  app.post<{ Params: { id: string } }>('/feedback/:id/refund', async (request, reply) => {
    strict(request, 'supportnew', 10, 3_600_000);
    const r = await askRefund(await customerId(request), idParam.parse(request.params.id));
    if (r.result === 'DONE') return { ticketId: r.ticketId };
    return respondChat(reply, r);
  });
  // Cheap count for the tab badge.
  app.get('/support/unread', async request => {
    strict(request, 'supportunread', 60);
    const p = request.principal!;
    if (p.kind === 'telegram' && !(await db.customer.findUnique({ where: { telegramUserId: p.user.id }, select: { id: true } }))) return { unread: 0, feedbackUnread: 0 };
    const id = await customerId(request);
    // Counted apart: an app without the feedback screens must not show a badge it can never clear.
    const [unread, chats] = await Promise.all([countUnreadAppTickets(id), listChats({ as: 'CUSTOMER', customerId: id })]);
    return { unread, feedbackUnread: chats.filter(c => c.unread > 0).length };
  });
  app.get<{ Params: { id: string } }>('/support/:id', async request => {
    strict(request, 'support', 60);
    const thread = await appTicketThread(await customerId(request), idParam.parse(request.params.id));
    if (!thread) throw httpError(404, 'NOT_FOUND');
    return thread;
  });
  // Opens a ticket for one of the caller's own orders (e.g. a payment that was not confirmed in time). An order that already has an open ticket returns it.
  app.post<{ Params: { id: string } }>('/orders/:id/support', async (request, reply) => {
    strict(request, 'supportnew', 10, 3_600_000);
    const body = ticketBody.parse(request.body);
    const r = await createAppTicket({ customerId: (await customerRow(request)).id, orderId: idParam.parse(request.params.id), message: body.message });
    if (r.result === 'NOT_FOUND') throw httpError(404, 'NOT_FOUND');
    if (r.result === 'UNAVAILABLE') throw httpError(503, 'SUPPORT_UNAVAILABLE');
    if (r.result === 'LIMIT') throw httpError(429, 'KOP_OCHIQ_MUROJAAT');
    return reply.code(r.result === 'CREATED' ? 201 : 200).send({ ticketId: r.ticketId, number: r.number, created: r.result === 'CREATED' });
  });
  // Opens a general conversation that is about no order (owner 2026-11-07). One unresolved one per customer: a second request returns the open one.
  app.post('/support', async (request, reply) => {
    strict(request, 'supportnew', 10, 3_600_000);
    const body = ticketBody.parse(request.body);
    const r = await createAppTicket({ customerId: (await customerRow(request)).id, message: body.message });
    if (r.result === 'NOT_FOUND') throw httpError(404, 'NOT_FOUND');
    if (r.result === 'UNAVAILABLE') throw httpError(503, 'SUPPORT_UNAVAILABLE');
    if (r.result === 'LIMIT') throw httpError(429, 'KOP_OCHIQ_MUROJAAT');
    return reply.code(r.result === 'CREATED' ? 201 : 200).send({ ticketId: r.ticketId, number: r.number, created: r.result === 'CREATED' });
  });
  app.post<{ Params: { id: string } }>('/support/:id/messages', async (request, reply) => {
    strict(request, 'supportmsg', 20);
    const body = messageBody.parse(request.body);
    const r = await addAppCustomerMessage({ customerId: await customerId(request), ticketId: idParam.parse(request.params.id), text: body.text, clientKey: body.clientKey });
    if (r.result === 'NOT_FOUND') throw httpError(404, 'NOT_FOUND');
    if (r.result === 'ALREADY_RESOLVED') throw httpError(409, 'MUROJAAT_YOPILGAN');
    if (r.result === 'TOO_MANY') throw httpError(429, 'KOP_XABAR');
    return reply.code(r.result === 'SENT' ? 201 : 200).send({ sent: r.result === 'SENT' });
  });

  // Rate the food of a delivered order (24 h after delivery; changing it is allowed in that time). Nothing about the taxi is rated here.
  const ratingBody = z.object({
    stars: z.number().int().min(1).max(5),
    reasons: z.array(z.enum(RATING_REASONS)).max(RATING_REASONS.length).optional(),
    note: z.string().trim().max(NOTE_MAX).optional(),
    /** Sent by an app whose form says that other customers will read the text. */
    publicText: z.boolean().optional(),
  }).strict();
  app.put<{ Params: { id: string } }>('/orders/:id/rating', async request => {
    strict(request, 'rate', 20);
    const id = idParam.parse(request.params.id);
    const body = ratingBody.parse(request.body);
    const order = await loadCustomerOrder(owner(request), id);
    if (!order) throw httpError(404, 'NOT_FOUND');
    const view = customerOrderView(order);
    const r = await rateOrder({ customerId: order.customerId, orderId: id, stars: body.stars, reasons: body.reasons ?? [], note: body.note }, { canRate: view.canRate });
    if (r.result === 'NOT_FOUND') throw httpError(404, 'NOT_FOUND');
    if (r.result === 'NOT_ALLOWED') throw httpError(409, 'BAHOLASH_MUMKIN_EMAS');
    if (r.result === 'CLOSED') throw httpError(409, 'BAHOLASH_MUDDATI_TUGADI');
    const pub = await syncOrderReview({ orderId: id, stars: body.stars, reasons: body.reasons ?? [], note: body.note ?? null, publicText: body.publicText ?? false });
    if (pub.newText) tellAdmins(order.restaurant.name, body.stars, body.note!.trim());
    return { order: await ownedView(request, id) };
  });

  // "I received my order": once, only for the order's own customer, only while the taxi is on its way or delivered. Idempotent.
  app.post<{ Params: { id: string } }>('/orders/:id/received', async request => {
    strict(request, 'received', 10);
    const id = idParam.parse(request.params.id);
    const order = await loadCustomerOrder(owner(request), id);
    if (!order) throw httpError(404, 'NOT_FOUND');
    const view = customerOrderView(order);
    if (view.receivedAt) return { order: view };
    if (!view.canConfirmReceived) throw httpError(409, 'NOT_YET');
    await db.$transaction(async tx => {
      const { count } = await tx.order.updateMany({ where: { id, customerReceivedAt: null }, data: { customerReceivedAt: new Date() } });
      if (count === 1) {
        await tx.orderEvent.create({ data: { orderId: id, actorTelegramId: audit(request), actorType: 'CUSTOMER', action: 'CUSTOMER_RECEIVED', fromStatus: order.status, toStatus: order.status } });
      }
    });
    return { order: await ownedView(request, id) };
  });

  // K8 "Yo'q, olmadim": once, only for the order's own customer, within 3 hours of the reported delivery. A signal for the admins: it never
  // changes the order or money by itself. On a DS courier order the delivery is flagged so the admin app shows it next to the courier.
  app.post<{ Params: { id: string } }>('/orders/:id/not-received', async request => {
    strict(request, 'notreceived', 5);
    const id = idParam.parse(request.params.id);
    const order = await loadCustomerOrder(owner(request), id);
    if (!order) throw httpError(404, 'NOT_FOUND');
    const view = customerOrderView(order);
    if (view.notReceivedAt) return { order: view };
    if (!view.canReportNotReceived) throw httpError(409, 'NOT_ALLOWED');
    const now = new Date();
    const courier = await db.$transaction(async tx => {
      const { count } = await tx.order.updateMany({ where: { id, customerNotReceivedAt: null, customerReceivedAt: null }, data: { customerNotReceivedAt: now } });
      if (count !== 1) return undefined;
      await tx.orderEvent.create({ data: { orderId: id, actorTelegramId: audit(request), actorType: 'CUSTOMER', action: 'CUSTOMER_NOT_RECEIVED', fromStatus: order.status, toStatus: order.status } });
      const d = await tx.courierDelivery.findFirst({
        where: { orderId: id, status: 'DELIVERED' },
        orderBy: { createdAt: 'desc' },
        select: { id: true, deliveredDistanceM: true, suspiciousDelivery: true, courier: { select: { name: true, phone: true } } },
      });
      if (d) await tx.courierDelivery.update({ where: { id: d.id }, data: { customerDisputeAt: now } });
      return d ?? null;
    });
    if (courier !== undefined) {
      const who = courier?.courier ? ` Kuryer: ${escapeHtml(courier.courier.name)} (${escapeHtml(courier.courier.phone)})` : '';
      const dist = courier?.deliveredDistanceM != null ? `, „Yetkazildi“ mijoz nuqtasidan ${courier.deliveredDistanceM} m da bosilgan` : '';
      const sus = courier?.suspiciousDelivery ? ' ⚠️ shubhali deb belgilangan' : '';
      await notifyAdmins(
        `🚩 Mijoz „Yo‘q, olmadim“ dedi: #${escapeHtml(order.code)} (${escapeHtml(order.restaurant.name)}), telefon ${escapeHtml(order.phoneSnapshot ?? '—')}.` +
        `${who}${dist}.${sus} Mijoz va kuryer bilan bog‘laning.`,
      ).catch(() => undefined);
    }
    return { order: await ownedView(request, id) };
  });

  // MOCK mode only (never in production): the safe test payment, the same path as the bot's MOCK button.
  app.post<{ Params: { id: string } }>('/orders/:id/mock-payment', async (request, reply: FastifyReply) => {
    strict(request, 'mockpay', 20);
    if (paymentMode() !== 'MOCK' || process.env.NODE_ENV === 'production') throw httpError(409, 'MOCK_PAYMENT_NOT_AVAILABLE');
    const id = idParam.parse(request.params.id);
    const order = await loadCustomerOrder(owner(request), id);
    if (!order) throw httpError(404, 'NOT_FOUND');
    const extra = order.shortages.find(s => s.status === 'PAYING')?.topUpPayment; // the difference of a changed order, paid in a test
    if (extra?.status === 'AWAITING' && extra.isTest && extra.card?.isTest) {
      await engine.ingestMock(extra.amountTiyin, extra.card.last4);
      await sweepShortages();
      return reply.send({ order: await ownedView(request, id) });
    }
    if (order.payment?.status !== 'AWAITING' || !order.payment.card?.isTest || !order.paymentIsTest) throw httpError(409, 'MOCK_PAYMENT_NOT_AVAILABLE');
    await engine.ingestMock(order.payment.amountTiyin, order.payment.card.last4);
    await advanceMockOrder(id).catch(err => request.log.error({ err }, 'mock auto-advance failed'));
    return reply.send({ order: await ownedView(request, id) });
  });
}
