import type { Order } from '@commercetools/platform-sdk';
import { DabusClient } from '../../src/clients/dabus';
import { syncShipment } from '../../src/sync/shipment-sync';

jest.mock('../../src/utils/logger.utils', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

it('prevents DeliveryAdded echo loops from Dabus-originated deliveries', async () => {
  const order = {
    id: 'order-1',
    version: 3,
    custom: { fields: { lastUpdatedBy: 'dabus' } },
    shippingInfo: {
      deliveries: [
        {
          id: 'delivery-1',
          key: 'TRACK-1',
          items: [],
          parcels: [
            {
              id: 'parcel-1',
              trackingData: { trackingId: 'TRACK-1', carrier: 'UPS' },
            },
          ],
        },
      ],
    },
  } as unknown as Order;
  const get = jest.fn(() => ({
    execute: jest.fn().mockResolvedValue({ body: order }),
  }));
  const upsertShipment = jest.fn();

  await expect(
    syncShipment(
      { type: 'DeliveryAdded', orderId: order.id },
      {
        apiRoot: {
          orders: () => ({ withId: () => ({ get }) }),
        } as never,
        dabus: { upsertShipment } as never,
      }
    )
  ).resolves.toBe('skipped');
  expect(upsertShipment).not.toHaveBeenCalled();
});

it('posts a DeliveryAdded to /shipment when the parent order was updated by Dabus', async () => {
  const order = {
    id: 'order-1',
    version: 3,
    orderNumber: 'O-1',
    custom: {
      type: { typeId: 'type', id: 'sync-type' },
      fields: { lastUpdatedBy: 'dabus' },
    },
    lineItems: [{ id: 'line-1', variant: { sku: 'SKU-1' } }],
    shippingInfo: {
      deliveries: [
        {
          id: 'delivery-1',
          key: 'merchant-center-delivery',
          items: [{ id: 'line-1', quantity: 1 }],
          parcels: [{ id: 'parcel-1' }],
        },
      ],
    },
  } as unknown as Order;
  const postOrder = jest.fn(() => ({
    execute: jest.fn().mockResolvedValue({ body: order }),
  }));
  const getOrder = jest.fn(() => ({
    execute: jest.fn().mockResolvedValue({ body: order }),
  }));
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const fetch = jest.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body as string });
    if (url.endsWith('/token')) {
      return new Response(JSON.stringify({ access_token: 'token' }), {
        status: 200,
      });
    }
    return new Response(url.endsWith('/shipment/merchant-center-delivery') ? '' : '{}', {
      status: url.endsWith('/shipment/merchant-center-delivery') ? 404 : 200,
    });
  }) as unknown as typeof global.fetch;
  const dabus = new DabusClient(
    {
      baseUrl: 'https://dabus.example/v1',
      tokenUrl: 'https://dabus.example/token',
      clientId: 'client',
      clientSecret: 'secret',
    },
    fetch
  );

  await expect(
    syncShipment(
      { type: 'DeliveryAdded', orderId: order.id },
      {
        apiRoot: {
          orders: () => ({
            withId: () => ({ get: getOrder, post: postOrder }),
          }),
        } as never,
        dabus,
      }
    )
  ).resolves.toBe('synced');

  const shipmentPost = calls.find(
    (call) => call.method === 'POST' && call.url.endsWith('/shipment')
  );
  expect(JSON.parse(shipmentPost?.body ?? '{}')).toEqual({
    order_number: 'O-1',
    tracking_number: 'merchant-center-delivery',
    carrier: 'Standard',
    status: 'shipped',
    items: [{ sku: 'SKU-1', qty: 1 }],
  });
  expect(postOrder).toHaveBeenCalledWith({
    body: {
      version: 3,
      actions: [
        {
          action: 'setCustomField',
          name: 'lastUpdatedBy',
          value: 'commercetools',
        },
      ],
    },
  });
});
