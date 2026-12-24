import type { Order } from '@commercetools/platform-sdk';
import { mapDabusShipmentToOrderActions } from '../../src/mappers/shipmentMapper';

type Deliveries = NonNullable<Order['shippingInfo']>['deliveries'];

function order(deliveries: Deliveries = []): Order {
  return {
    id: 'order-id',
    orderNumber: 'O-1',
    lineItems: [
      { id: 'line-1', quantity: 2, variant: { sku: 'SKU-1' } },
      { id: 'line-2', quantity: 1, variant: { sku: 'SKU-2' } },
    ],
    shippingInfo: { deliveries },
  } as unknown as Order;
}

describe('shipment mapper', () => {
  it('creates an addDelivery action with line items and parcel tracking', () => {
    const result = mapDabusShipmentToOrderActions(order(), {
      order_number: 'O-1',
      tracking_number: 'TRACK/123',
      carrier: 'UPS',
      items: [{ sku: 'sku-1', qty: 1 }],
    });

    expect(result.action).toBe('update');
    if (result.action !== 'update') return;
    expect(result.actions[0]).toEqual({
      action: 'addDelivery',
      deliveryKey: 'TRACK-123',
      items: [{ id: 'line-1', quantity: 1 }],
      parcels: [
        {
          trackingData: {
            trackingId: 'TRACK/123',
            carrier: 'UPS',
            isReturn: false,
          },
        },
      ],
    });
    expect(result.actions).toContainEqual({
      action: 'changeShipmentState',
      shipmentState: 'Partial',
    });
  });

  it('defaults to all unfulfilled quantities and calculates Shipped', () => {
    const result = mapDabusShipmentToOrderActions(
      order([
        {
          id: 'delivery-1',
          createdAt: '2026-01-01T00:00:00.000Z',
          items: [{ id: 'line-1', quantity: 1 }],
          parcels: [],
        },
      ]),
      {
        order_number: 'O-1',
        tracking_number: 'TRACK-2',
        items: [],
      }
    );

    expect(result.action).toBe('update');
    if (result.action !== 'update') return;
    expect(result.actions[0]).toMatchObject({
      action: 'addDelivery',
      items: [
        { id: 'line-1', quantity: 1 },
        { id: 'line-2', quantity: 1 },
      ],
    });
    expect(result.actions).toContainEqual({
      action: 'changeShipmentState',
      shipmentState: 'Shipped',
    });
  });

  it.each([
    {
      id: 'delivery-1',
      key: 'TRACK-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      items: [],
      parcels: [],
    },
    {
      id: 'delivery-2',
      createdAt: '2026-01-01T00:00:00.000Z',
      items: [],
      parcels: [{ id: 'parcel-1', createdAt: '2026-01-01T00:00:00.000Z', trackingData: { trackingId: 'TRACK-1' } }],
    },
  ])('returns unchanged for an existing delivery', (delivery) => {
    expect(
      mapDabusShipmentToOrderActions(
        order([delivery]),
        {
          order_number: 'O-1',
          tracking_number: 'TRACK-1',
        }
      )
    ).toEqual({ action: 'unchanged' });
  });
});
