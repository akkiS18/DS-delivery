import { WHOLE_REFUND } from '../refunds/workflow.js';
import type { OrderStatus } from '@prisma/client';
import { db } from '../../lib/db.js';
import type { PaymentEngineV3 } from '../payment/engine.js';
import { REJECT_REASONS } from '../restaurant/acceptance.js';
import { performOrderAction, type OrderAction } from '../restaurant-orders/service.js';
import { adminShortageAction, ShortageError } from '../order-shortage/service.js';
import { isSupportAdmin } from '../support/service.js';
import { adminRecoverDispatch } from '../taxi/recovery.js';
import { completeDelivery, respondToTaxi } from '../taxi/service.js';
import { adminActionsFor, type AdminActionReason, type AdminOrderAction } from './actions.js';
import {
  adminAssignOrderCourier,
  adminBackToPreparing,
  adminCourierStep,
  adminReopenOrder,
  adminSwitchOrderToTaxi,
} from './control.js';

export type AdminActResult =
  | { ok: true; status: string }
  | { ok: false; httpStatus: 400 | 404 | 409; error: string; status?: string };

const TAXI_ERRORS = new Set([
  'TAKSI_SOROVI_TOPILMADI', 'TAKSI_SOROVI_ESKIRGAN', 'TAKSI_HALI_YUBORILMAGAN', 'BUYURTMA_HALI_TAYYOR_EMAS', 'BUYURTMA_BEKOR_QILINGAN',
  'QAYTARISH_JARAYONIDA', 'TOLOV_TASDIQLANMAGAN', 'BUYURTMA_YETKAZISH_UCHUN_FAOL_EMAS',
]);

/**
 * One "Boshqarish" button of DS Admin (owner decision 2026-12-16). The order must still be in the state the administrator saw
 * (expectedStatus) and the action must be one adminActionsFor offers now; then it runs through the very service the restaurant or taxi
 * app uses, labelled `admin:<telegramId>`, and an ADMIN_ACTION order event + admin audit row keep the reason. A tap that lost a race
 * with the restaurant or another administrator gets STALE (409) and changes nothing.
 */
export async function adminOrderAction(engine: PaymentEngineV3, input: {
  adminTelegramId: string; code: string; action: AdminOrderAction; expectedStatus: string; reason: AdminActionReason;
  note?: string | undefined; rejectReason?: (typeof REJECT_REASONS)[number] | undefined;
  courierId?: string | undefined; taxiCompanyId?: string | undefined; deliveryFeeSom?: number | undefined;
}): Promise<AdminActResult> {
  if (!isSupportAdmin(input.adminTelegramId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const order = await db.order.findUnique({
    where: { code: input.code },
    select: {
      id: true, restaurantId: true, status: true, createdViaBot: true, isDemo: true, paymentIsTest: true,
      restaurantDeadlineAt: true, deliveryMode: true, deliveryPreference: true,
      payment: { select: { method: true, status: true } },
      refundRequests: { where: WHOLE_REFUND, orderBy: { number: 'desc' }, take: 1, select: { status: true } },
      shortages: { select: { status: true } },
      taxiDispatches: { orderBy: { attemptNo: 'desc' }, take: 1, select: { id: true, status: true } },
      courierDeliveries: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, status: true, courierId: true } },
    },
  });
  if (!order || !order.createdViaBot || order.isDemo) return { ok: false, httpStatus: 404, error: 'NOT_FOUND' };
  if (order.status !== input.expectedStatus) return { ok: false, httpStatus: 409, error: 'STALE', status: order.status };
  const dispatch = order.taxiDispatches[0] ?? null;
  const courier = order.courierDeliveries[0] ?? null;
  const offered = adminActionsFor({
    ...order,
    refund: order.refundRequests[0] ?? null,
    taxi: dispatch,
    courier: courier ? { status: courier.status, courierId: courier.courierId } : null,
  });
  if (!offered.includes(input.action)) return { ok: false, httpStatus: 409, error: 'INVALID_STATE', status: order.status };
  if (input.action === 'REJECT' && !input.rejectReason) return { ok: false, httpStatus: 409, error: 'REJECT_REASON_REQUIRED', status: order.status };
  if (input.action === 'ASSIGN_COURIER' && !input.courierId) return { ok: false, httpStatus: 400, error: 'COURIER_REQUIRED', status: order.status };

  const label = `admin:${input.adminTelegramId}`;
  if (input.action === 'ASSIGN_COURIER') {
    const r = await adminAssignOrderCourier({
      adminTelegramId: input.adminTelegramId, orderId: order.id, expectedStatus: input.expectedStatus,
      courierId: input.courierId!, deliveryFeeSom: input.deliveryFeeSom,
    });
    if (!r.ok) return r;
  } else if (input.action === 'SWITCH_TO_TAXI') {
    const r = await adminSwitchOrderToTaxi({
      adminTelegramId: input.adminTelegramId, orderId: order.id, expectedStatus: input.expectedStatus,
      taxiCompanyId: input.taxiCompanyId,
    });
    if (!r.ok) return r;
  } else if (input.action === 'COURIER_PICKED_UP' || input.action === 'COURIER_DELIVERED') {
    const r = await adminCourierStep({
      adminTelegramId: input.adminTelegramId, orderId: order.id, expectedStatus: input.expectedStatus, action: input.action,
    });
    if (!r.ok) return r;
  } else if (input.action === 'BACK_TO_PREPARING') {
    const r = await adminBackToPreparing({
      adminTelegramId: input.adminTelegramId, orderId: order.id, expectedStatus: input.expectedStatus,
    });
    if (!r.ok) return r;
  } else if (input.action === 'REOPEN_ORDER') {
    const r = await adminReopenOrder({
      adminTelegramId: input.adminTelegramId, orderId: order.id, expectedStatus: input.expectedStatus,
    });
    if (!r.ok) return r;
  } else if (input.action === 'SHORTAGE_KEEP' || input.action === 'SHORTAGE_CANCEL' || input.action === 'SHORTAGE_PAID') {
    try { await adminShortageAction(engine, order.id, input.action, label); }
    catch (err) { if (err instanceof ShortageError) return { ok: false, httpStatus: 409, error: err.message, status: order.status }; throw err; }
  } else if (input.action.startsWith('TAXI_')) {
    if (!dispatch) return { ok: false, httpStatus: 409, error: 'INVALID_STATE', status: order.status };
    const actor = { actorTelegramId: label, actorAdminId: input.adminTelegramId, dispatchId: dispatch.id };
    try {
      if (input.action === 'TAXI_DELIVERED') {
        const r = await completeDelivery(actor);
        if (!r.changed) return { ok: false, httpStatus: 409, error: 'STALE', status: 'COMPLETED' };
      } else if (input.action === 'TAXI_SENT' && dispatch.status === 'DECLINED') {
        const trimmed = input.note?.trim() ?? '';
        const recoveryNote = (trimmed.length >= 10 ? trimmed : `Admin boshqaruv (${input.reason})${trimmed ? `: ${trimmed}` : ''}`).slice(0, 300);
        const r = await adminRecoverDispatch({ adminTelegramId: input.adminTelegramId, dispatchId: dispatch.id, action: 'DRIVER_SENT', note: recoveryNote });
        if (r.result !== 'DONE') return { ok: false, httpStatus: 409, error: 'STALE', status: order.status };
      } else {
        const r = await respondToTaxi({ ...actor, action: input.action === 'TAXI_ACCEPT' ? 'ACCEPT' : 'SENT' });
        if (!r.changed) return { ok: false, httpStatus: 409, error: 'STALE', status: order.status };
      }
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (TAXI_ERRORS.has(code)) return { ok: false, httpStatus: 409, error: 'STALE', status: order.status };
      throw err;
    }
  } else {
    const r = await performOrderAction(engine, order.restaurantId, order.id, input.action as OrderAction, {
      expectedStatus: input.expectedStatus, ...(input.action === 'REJECT' ? { reason: input.rejectReason } : {}),
    }, { adminTelegramId: input.adminTelegramId });
    if (!r.ok) return { ok: false, httpStatus: r.httpStatus, error: r.error, ...(r.status ? { status: r.status } : {}) };
  }

  const after = await db.order.findUniqueOrThrow({ where: { id: order.id }, select: { status: true } });
  const details = {
    action: input.action, reason: input.reason,
    ...(input.note ? { note: input.note } : {}),
    ...(input.rejectReason ? { rejectReason: input.rejectReason } : {}),
    ...(input.courierId ? { courierId: input.courierId } : {}),
    ...(input.taxiCompanyId ? { taxiCompanyId: input.taxiCompanyId } : {}),
    ...(input.deliveryFeeSom !== undefined ? { deliveryFeeSom: input.deliveryFeeSom } : {}),
  };
  await db.orderEvent.create({ data: {
    orderId: order.id, actorTelegramId: label, actorType: 'ADMIN', action: 'ADMIN_ACTION',
    fromStatus: order.status as OrderStatus, toStatus: after.status, details,
  } });
  await db.adminAuditEvent.create({ data: {
    actorId: input.adminTelegramId, action: `ORDER_${input.action}`, targetType: 'Order', targetId: order.id, details: { code: input.code, ...details },
  } });
  return { ok: true, status: after.status };
}
