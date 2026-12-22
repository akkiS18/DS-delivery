import type { FastifyInstance } from 'fastify';
import { requireRestaurantSession } from '../restaurant-auth/routes.js';
import { requireManager } from '../restaurant-finance/pin.js';
import { missedQuerySchema, missedReport } from './missed.js';
import {
  customerPickupSchema, getOperations, prepSchema, setCustomerPickup, setDefaultPrep, setPaused, setTimezone, setWorkingHours, statusSchema, timezoneSchema, workingHoursSchema,
} from './service.js';

/** The restaurant id comes from the Bearer session only; bodies are strict so a client-sent restaurantId is a 400. */
export async function restaurantOperationsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onSend', async (_request, reply, payload) => { reply.header('Cache-Control', 'no-store'); return payload; });

  app.get('/operations', async request => {
    const s = await requireRestaurantSession(request);
    return getOperations(s.restaurant.id);
  });

  // Orders the restaurant lost by itself: why, and how much money that was. Read-only, own orders only.
  app.get('/missed-orders', async request => {
    const s = await requireRestaurantSession(request);
    return missedReport(s.restaurant.id, missedQuerySchema.parse(request.query).period);
  });

  app.patch('/operations/status', async request => {
    const s = await requireRestaurantSession(request);
    return setPaused(s.restaurant.id, statusSchema.parse(request.body));
  });

  app.put('/operations/working-hours', async request => {
    const s = await requireRestaurantSession(request);
    await requireManager(s.sessionId, s.restaurant.id, 'hours');
    return setWorkingHours(s.restaurant.id, workingHoursSchema.parse(request.body).days);
  });

  // Working hours are evaluated in this IANA zone for new checkouts.
  app.patch('/operations/timezone', async request => {
    const s = await requireRestaurantSession(request);
    await requireManager(s.sessionId, s.restaurant.id, 'hours');
    return setTimezone(s.restaurant.id, timezoneSchema.parse(request.body).timezone);
  });

  app.patch('/operations/prep-time', async request => {
    const s = await requireRestaurantSession(request);
    return setDefaultPrep(s.restaurant.id, prepSchema.parse(request.body).defaultPrepMinutes);
  });

  // "Mijoz o‘zi olib ketadi": whether customers may choose to collect their order here.
  app.patch('/operations/customer-pickup', async request => {
    const s = await requireRestaurantSession(request);
    return setCustomerPickup(s.restaurant.id, customerPickupSchema.parse(request.body).enabled);
  });
}
