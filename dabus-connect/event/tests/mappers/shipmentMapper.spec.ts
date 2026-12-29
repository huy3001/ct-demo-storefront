import type { Delivery, Order } from '@commercetools/platform-sdk';
import { mapOrderDeliveryToShipment } from '../../src/mappers/shipmentMapper';

const order = {
  id: 'order-id',
  orderNumber: 'O-1',
  shipmentState: 'Partial',
  lineItems: [
    { id: 'line-1', quantity: 2, variant: { sku: 'SKU-1' } },
    { id: 'line-2', quantity: 1, variant: { sku: 'SKU-2' } },
  ],
} as unknown as Order;

describe('shipment mapper', () => {
  it('maps a Delivery and Parcel to the Dabus shipment shape', () => {
    const delivery = {
      id: 'delivery-1',
      items: [{ id: 'line-2', quantity: 1 }],
      parcels: [
        {
          id: 'parcel-1',
          trackingData: {
            trackingId: 'TRACK-1',
            carrier: 'UPS',
          },
        },
      ],
    } as Delivery;

    expect(mapOrderDeliveryToShipment(order, delivery)).toEqual({
      order_number: 'O-1',
      tracking_number: 'TRACK-1',
      carrier: 'UPS',
      status: 'shipped',
      items: [{ sku: 'SKU-2', qty: 1 }],
    });
  });

  it('falls back to the delivery id without tracking data', () => {
    expect(mapOrderDeliveryToShipment(order, {
      id: 'delivery-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      items: [{ id: 'line-1', quantity: 1 }],
      parcels: [],
    } as Delivery)).toEqual({
      order_number: 'O-1',
      tracking_number: 'delivery-1',
      carrier: 'Standard',
      status: 'shipped',
      items: [{ sku: 'SKU-1', qty: 1 }],
    });
  });
});
