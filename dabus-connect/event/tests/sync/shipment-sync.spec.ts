import type { Order } from '@commercetools/platform-sdk';
import { syncShipment } from '../../src/sync/shipment-sync';

jest.mock('../../src/utils/logger.utils', () => ({
  logger: { info: jest.fn() },
}));

it('prevents DeliveryAdded echo loops from Dabus-originated orders', async () => {
  const order = {
    id: 'order-1',
    custom: { fields: { lastUpdatedBy: 'dabus' } },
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
