import { parseSyncMessage, routeSync } from '../../src/sync/router';
import { syncCategory } from '../../src/sync/category-sync';
import { syncInventorySource } from '../../src/sync/inventory-source-sync';
import { syncAttributes } from '../../src/sync/attribute-sync';

jest.mock('../../src/sync/category-sync', () => ({
  syncCategory: jest.fn().mockResolvedValue('synced'),
}));
jest.mock('../../src/sync/inventory-source-sync', () => ({
  syncInventorySource: jest.fn().mockResolvedValue('synced'),
}));
jest.mock('../../src/sync/attribute-sync', () => ({
  syncAttributes: jest.fn().mockResolvedValue('synced'),
}));

const dependencies = {
  apiRoot: {} as never,
  dabus: {} as never,
};

describe('Change notification routing', () => {
  it.each([
    ['category', syncCategory],
    ['channel', syncInventorySource],
    ['product-type', syncAttributes],
  ] as const)(
    'parses and routes %s ResourceCreated and ResourceUpdated changes',
    async (typeId, handler) => {
      for (const notificationType of [
        'ResourceCreated',
        'ResourceUpdated',
      ] as const) {
        const message = parseSyncMessage({
          notificationType,
          resource: { typeId, id: `${typeId}-1` },
        });
        expect(message).toEqual({
          notificationType,
          resource: { typeId, id: `${typeId}-1` },
        });
        await expect(routeSync(message!, dependencies, '')).resolves.toBe(
          'synced'
        );
        expect(handler).toHaveBeenCalledWith(`${typeId}-1`, dependencies);
      }
    }
  );

  it('rejects Change notifications for message-only resources', () => {
    expect(
      parseSyncMessage({
        notificationType: 'ResourceUpdated',
        resource: { typeId: 'order', id: 'order-1' },
      })
    ).toBeUndefined();
  });

  it.each(['order', 'business-unit', 'customer', 'product', 'inventory-entry'])(
    'accepts Message notifications for %s',
    (typeId) => {
      expect(parseSyncMessage({
        notificationType: 'Message',
        type: 'SomeMessage',
        resource: { typeId, id: `${typeId}-1` },
      })).toMatchObject({
        notificationType: 'Message',
        resource: { typeId, id: `${typeId}-1` },
      });
    }
  );

  it('rejects untyped Message notifications for change-only resources', () => {
    expect(parseSyncMessage({
      notificationType: 'Message',
      resource: { typeId: 'product-type', id: 'type-1' },
    })).toBeUndefined();
  });
});
