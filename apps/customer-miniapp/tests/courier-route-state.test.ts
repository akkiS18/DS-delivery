import { describe, expect, it } from 'vitest';
import { parseRouteInput, resolveRoutePlan } from '../src/courier-route/state';

describe('courier-route state & target resolution', () => {
  it('returns idle with no route or pins when no offer and no active deliveries', () => {
    const parsed = parseRouteInput(
      JSON.stringify({
        courier: { lat: 40.03, lng: 65.667 },
        transport: 'MOTO',
        offer: null,
        activeDeliveries: [],
        selectedDeliveryId: null,
        bottomInsetPx: 180,
      }),
    );
    expect(parsed).not.toBeNull();
    const plan = resolveRoutePlan(parsed!);
    expect(plan.mode).toBe('idle');
    expect(plan.primary).toBeNull();
    expect(plan.pins).toHaveLength(0);
  });

  it('previews restaurant -> customer on an incoming 40 s offer', () => {
    const parsed = parseRouteInput(
      JSON.stringify({
        courier: { lat: 40.031, lng: 65.668 },
        transport: 'CAR',
        offer: {
          id: 'off-1',
          orderCode: '1042',
          restaurant: { lat: 40.030, lng: 65.667, label: 'Oshxona' },
          customer: { lat: 40.024, lng: 65.658 },
        },
        activeDeliveries: [],
        selectedDeliveryId: null,
        bottomInsetPx: 320,
      }),
    );
    const plan = resolveRoutePlan(parsed!);
    expect(plan.mode).toBe('offer');
    expect(plan.primary?.kind).toBe('offer');
    expect(plan.primary?.from).toMatchObject({ lat: 40.030, lng: 65.667 });
    expect(plan.primary?.to).toMatchObject({ lat: 40.024, lng: 65.658 });
    expect(plan.pins.map(p => p.kind)).toEqual(['restaurant', 'customer']);
  });

  it('shows courier -> restaurant primary and restaurant -> customer preview when ASSIGNED', () => {
    const parsed = parseRouteInput(
      JSON.stringify({
        courier: { lat: 40.032, lng: 65.669 },
        transport: 'MOTO',
        offer: null,
        activeDeliveries: [
          {
            id: 'd-1',
            orderCode: '2001',
            status: 'ASSIGNED',
            restaurant: { lat: 40.030, lng: 65.667, label: 'Burger' },
            customer: { lat: 40.024, lng: 65.658 },
          },
        ],
        selectedDeliveryId: null,
        bottomInsetPx: 240,
      }),
    );
    const plan = resolveRoutePlan(parsed!);
    expect(plan.mode).toBe('active');
    expect(plan.primary?.kind).toBe('pickup');
    expect(plan.preview).not.toBeNull();
    expect(plan.pins.map(p => p.kind)).toEqual(['restaurant', 'customer']);
  });

  it('picks nearest customer by default for 2 batched PICKED_UP orders and switches when selectedDeliveryId changes', () => {
    const base = {
      courier: { lat: 40.030, lng: 65.667 },
      transport: 'BIKE',
      offer: null,
      activeDeliveries: [
        {
          id: 'far',
          orderCode: '3001',
          status: 'PICKED_UP',
          restaurant: { lat: 40.030, lng: 65.667 },
          customer: { lat: 40.050, lng: 65.690 },
        },
        {
          id: 'near',
          orderCode: '3002',
          status: 'PICKED_UP',
          restaurant: { lat: 40.030, lng: 65.667 },
          customer: { lat: 40.031, lng: 65.668 },
        },
      ],
      bottomInsetPx: 240,
    };

    const autoPlan = resolveRoutePlan(parseRouteInput(JSON.stringify({ ...base, selectedDeliveryId: null }))!);
    expect(autoPlan.targetDeliveryId).toBe('near');
    expect(autoPlan.primary?.kind).toBe('dropoff');
    expect(autoPlan.pins.find(p => p.deliveryId === 'near')?.kind).toBe('customer');
    expect(autoPlan.pins.find(p => p.deliveryId === 'far')?.kind).toBe('customer-secondary');

    const manualPlan = resolveRoutePlan(parseRouteInput(JSON.stringify({ ...base, selectedDeliveryId: 'far' }))!);
    expect(manualPlan.targetDeliveryId).toBe('far');
    expect(manualPlan.pins.find(p => p.deliveryId === 'far')?.kind).toBe('customer');
    expect(manualPlan.pins.find(p => p.deliveryId === 'near')?.kind).toBe('customer-secondary');
  });

  it('rejects malformed JSON safely', () => {
    expect(parseRouteInput('{bad')).toBeNull();
    expect(parseRouteInput('null')).toBeNull();
  });
});
