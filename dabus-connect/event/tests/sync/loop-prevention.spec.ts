import { syncCategory } from '../../src/sync/category-sync';
import { syncCompany } from '../../src/sync/company-sync';
import { syncCustomer } from '../../src/sync/customer-sync';
import { syncInventoryEntry } from '../../src/sync/inventory-entry-sync';
import { syncInventorySource } from '../../src/sync/inventory-source-sync';
import { syncProduct } from '../../src/sync/product-sync';
import { syncAttributes } from '../../src/sync/attribute-sync';

const resource = {
  id: 'resource-id',
  custom: { fields: { lastUpdatedBy: 'dabus' } },
};

it.each([
  ['category', 'categories', syncCategory],
  ['business-unit', 'businessUnits', syncCompany],
  ['customer', 'customers', syncCustomer],
  ['channel', 'channels', syncInventorySource],
  ['inventory-entry', 'inventory', syncInventoryEntry],
  ['product', 'products', syncProduct],
  ['product-type', 'productTypes', syncAttributes],
] as const)('skips %s writes stamped by Dabus', async (_type, collection, sync) => {
  const dabus = { upsertCategory: jest.fn() } as never;
  const get = jest.fn(() => ({
    execute: jest.fn().mockResolvedValue({ body: resource }),
  }));
  const withId = jest.fn(() => ({ get }));
  const apiRoot = { [collection]: () => ({ withId }) } as never;

  await expect(sync('resource-id', { apiRoot, dabus })).resolves.toBe('skipped');
  expect(get).toHaveBeenCalledTimes(1);
  expect(withId).toHaveBeenCalledWith({ ID: 'resource-id' });
});

it.each([
  ['product', 'products', syncProduct],
  ['product-type', 'productTypes', syncAttributes],
] as const)('uses the dedicated client identity for %s loop prevention', async (_type, collection, sync) => {
  const previous = process.env.CTP_DABUS_CLIENT_ID;
  process.env.CTP_DABUS_CLIENT_ID = 'service-client';
  const get = jest.fn(() => ({
    execute: jest.fn().mockResolvedValue({
      body: { id: 'resource-id', lastModifiedBy: { clientId: 'service-client' } },
    }),
  }));
  try {
    await expect(sync('resource-id', {
      apiRoot: { [collection]: () => ({ withId: () => ({ get }) }) } as never,
      dabus: {} as never,
    })).resolves.toBe('skipped');
  } finally {
    if (previous === undefined) delete process.env.CTP_DABUS_CLIENT_ID;
    else process.env.CTP_DABUS_CLIENT_ID = previous;
  }
});
