import { haversineMeters, type LatLng, type TransportMode } from './router';

export const OFF_ROUTE_THRESHOLD_M = 45;

export interface RoutePoint {
  lat: number;
  lng: number;
  label?: string;
}

export interface ActiveDeliveryInput {
  id: string;
  orderCode: string;
  status: string;
  restaurant: RoutePoint | null;
  customer: RoutePoint | null;
}

export interface OfferInput {
  id: string;
  orderCode: string;
  restaurant: RoutePoint | null;
  customer: RoutePoint | null;
}

export interface CourierPositionInput {
  lat: number;
  lng: number;
  bearing?: number | null;
}

export interface CourierRouteInput {
  courier: CourierPositionInput | null;
  transport: TransportMode;
  offer: OfferInput | null;
  activeDeliveries: ActiveDeliveryInput[];
  selectedDeliveryId: string | null;
  bottomInsetPx: number;
}

export interface RouteLegSpec {
  from: LatLng;
  to: LatLng;
  kind: 'offer' | 'pickup' | 'dropoff';
}

export interface RoutePinSpec {
  kind: 'restaurant' | 'customer' | 'customer-secondary';
  deliveryId: string;
  orderCode: string;
  lat: number;
  lng: number;
  label?: string;
}

export interface ResolvedRoutePlan {
  mode: 'idle' | 'offer' | 'active';
  targetDeliveryId: string | null;
  primary: RouteLegSpec | null;
  preview: { from: LatLng; to: LatLng } | null;
  pins: RoutePinSpec[];
}

function isPoint(v: unknown): v is RoutePoint {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.lat === 'number' && Number.isFinite(o.lat) && typeof o.lng === 'number' && Number.isFinite(o.lng);
}

function parsePoint(v: unknown): RoutePoint | null {
  if (!isPoint(v)) return null;
  const label = (v as { label?: unknown }).label;
  return typeof label === 'string' && label.trim()
    ? { lat: v.lat, lng: v.lng, label }
    : { lat: v.lat, lng: v.lng };
}

function parseTransport(v: unknown): TransportMode {
  return v === 'CAR' || v === 'MOTO' || v === 'BIKE' || v === 'FOOT' ? v : 'MOTO';
}

export function parseRouteInput(json: string): CourierRouteInput | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;

  let courier: CourierPositionInput | null = null;
  if (isPoint(o.courier)) {
    const c = o.courier as unknown as Record<string, unknown>;
    courier = {
      lat: c.lat as number,
      lng: c.lng as number,
      bearing: typeof c.bearing === 'number' && Number.isFinite(c.bearing) ? c.bearing : null,
    };
  }

  let offer: OfferInput | null = null;
  if (o.offer && typeof o.offer === 'object') {
    const off = o.offer as Record<string, unknown>;
    if (typeof off.id === 'string' && off.id) {
      offer = {
        id: off.id,
        orderCode: typeof off.orderCode === 'string' ? off.orderCode : '',
        restaurant: parsePoint(off.restaurant),
        customer: parsePoint(off.customer),
      };
    }
  }

  const activeDeliveries: ActiveDeliveryInput[] = [];
  if (Array.isArray(o.activeDeliveries)) {
    for (const item of o.activeDeliveries) {
      if (!item || typeof item !== 'object') continue;
      const d = item as Record<string, unknown>;
      if (typeof d.id !== 'string' || !d.id || typeof d.status !== 'string') continue;
      activeDeliveries.push({
        id: d.id,
        orderCode: typeof d.orderCode === 'string' ? d.orderCode : '',
        status: d.status,
        restaurant: parsePoint(d.restaurant),
        customer: parsePoint(d.customer),
      });
    }
  }

  return {
    courier,
    transport: parseTransport(o.transport),
    offer,
    activeDeliveries,
    selectedDeliveryId: typeof o.selectedDeliveryId === 'string' && o.selectedDeliveryId ? o.selectedDeliveryId : null,
    bottomInsetPx: typeof o.bottomInsetPx === 'number' && Number.isFinite(o.bottomInsetPx)
      ? Math.max(0, Math.round(o.bottomInsetPx))
      : 0,
  };
}

function chooseTargetDelivery(
  deliveries: readonly ActiveDeliveryInput[],
  selectedId: string | null,
  courier: LatLng | null,
): ActiveDeliveryInput {
  if (selectedId) {
    const explicit = deliveries.find(d => d.id === selectedId);
    if (explicit) return explicit;
  }
  const dropoffReady = deliveries.filter(d => (d.status === 'PICKED_UP' || d.status === 'ARRIVED') && d.customer);
  if (dropoffReady.length >= 2 && courier) {
    let best = dropoffReady[0]!;
    let bestDist = haversineMeters(courier, best.customer!);
    for (let i = 1; i < dropoffReady.length; i++) {
      const cand = dropoffReady[i]!;
      const dist = haversineMeters(courier, cand.customer!);
      if (dist < bestDist) {
        bestDist = dist;
        best = cand;
      }
    }
    return best;
  }
  return deliveries[0]!;
}

export function resolveRoutePlan(input: CourierRouteInput): ResolvedRoutePlan {
  if (input.offer) {
    const off = input.offer;
    const pins: RoutePinSpec[] = [];
    if (off.restaurant) {
      pins.push({
        kind: 'restaurant',
        deliveryId: off.id,
        orderCode: off.orderCode,
        lat: off.restaurant.lat,
        lng: off.restaurant.lng,
        label: off.restaurant.label,
      });
    }
    if (off.customer) {
      pins.push({
        kind: 'customer',
        deliveryId: off.id,
        orderCode: off.orderCode,
        lat: off.customer.lat,
        lng: off.customer.lng,
        label: off.customer.label,
      });
    }
    const primary: RouteLegSpec | null =
      off.restaurant && off.customer
        ? { from: off.restaurant, to: off.customer, kind: 'offer' }
        : null;
    return { mode: 'offer', targetDeliveryId: null, primary, preview: null, pins };
  }

  if (input.activeDeliveries.length > 0) {
    const target = chooseTargetDelivery(input.activeDeliveries, input.selectedDeliveryId, input.courier);
    const pins: RoutePinSpec[] = [];
    const isDropoff = target.status === 'PICKED_UP' || target.status === 'ARRIVED';

    if (target.restaurant && !isDropoff) {
      pins.push({
        kind: 'restaurant',
        deliveryId: target.id,
        orderCode: target.orderCode,
        lat: target.restaurant.lat,
        lng: target.restaurant.lng,
        label: target.restaurant.label,
      });
    }
    if (target.customer) {
      pins.push({
        kind: 'customer',
        deliveryId: target.id,
        orderCode: target.orderCode,
        lat: target.customer.lat,
        lng: target.customer.lng,
        label: target.customer.label,
      });
    }

    for (const other of input.activeDeliveries) {
      if (other.id === target.id) continue;
      if (other.customer) {
        pins.push({
          kind: 'customer-secondary',
          deliveryId: other.id,
          orderCode: other.orderCode,
          lat: other.customer.lat,
          lng: other.customer.lng,
          label: other.customer.label,
        });
      }
    }

    let primary: RouteLegSpec | null = null;
    let preview: { from: LatLng; to: LatLng } | null = null;

    if (!isDropoff) {
      if (input.courier && target.restaurant) {
        primary = { from: input.courier, to: target.restaurant, kind: 'pickup' };
      }
      if (target.restaurant && target.customer) {
        preview = { from: target.restaurant, to: target.customer };
      }
    } else if (input.courier && target.customer) {
      primary = { from: input.courier, to: target.customer, kind: 'dropoff' };
    }

    return { mode: 'active', targetDeliveryId: target.id, primary, preview, pins };
  }

  return { mode: 'idle', targetDeliveryId: null, primary: null, preview: null, pins: [] };
}
