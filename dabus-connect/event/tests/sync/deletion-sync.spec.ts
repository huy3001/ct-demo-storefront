import { parseSyncMessage, routeSync } from '../../src/sync/router';

function throwingApiRoot() {
  return new Proxy(
    {},
    {
      get() {
        throw new Error('commercetools GET must not be called');
      },
    }
  ) as never;
}

const dabus = {
  deleteProduct: jest.fn(),
  deleteCategory: jest.fn(),
  deleteInventorySource: jest.fn(),
  deleteInventoryItem: jest.fn(),
  deleteCustomer: jest.fn(),
  deleteCompany: jest.fn(),
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ResourceDeleted synchronization', () => {
  it.each([
    [
      'category',
      { key: 'category-key', slug: { 'en-US': 'category-slug' } },
      'deleteCategory',
      ['category-key'],
    ],
    [
      'channel',
      { key: 'warehouse-key' },
      'deleteInventorySource',
      ['warehouse-key'],
    ],
    [
      'inventory-entry',
      { key: 'SKU-123-WEST-EU', sku: 'SKU-123' },
      'deleteInventoryItem',
      ['WEST-EU', 'SKU-123'],
    ],
    [
      'customer',
      { email: 'customer@example.com', key: 'customer-key' },
      'deleteCustomer',
      ['customer@example.com'],
    ],
    [
      'business-unit',
      { key: 'company-key' },
      'deleteCompany',
      ['company-key'],
    ],
  ] as const)(
    'deletes %s using resource identifiers without a commercetools GET',
    async (typeId, resourceUserProvidedIdentifiers, method, args) => {
      const message = parseSyncMessage({
        notificationType: 'ResourceDeleted',
        resource: { typeId, id: `${typeId}-id` },
        resourceUserProvidedIdentifiers,
      });

      expect(message?.resourceUserProvidedIdentifiers).toEqual(
        resourceUserProvidedIdentifiers
      );
      await expect(
        routeSync(
          message!,
          { apiRoot: throwingApiRoot(), dabus: dabus as never },
          ''
        )
      ).resolves.toBe('deleted');
      expect(dabus[method]).toHaveBeenCalledWith(...args);
    }
  );

  it('uses localized category slug and resource id fallbacks', async () => {
    const slugMessage = parseSyncMessage({
      notificationType: 'ResourceDeleted',
      resource: { typeId: 'category', id: 'category-id' },
      resourceUserProvidedIdentifiers: { slug: { en: 'localized-name' } },
    });
    await routeSync(
      slugMessage!,
      { apiRoot: throwingApiRoot(), dabus: dabus as never },
      ''
    );

    const idMessage = parseSyncMessage({
      notificationType: 'ResourceDeleted',
      resource: { typeId: 'channel', id: 'channel-id' },
    });
    await routeSync(
      idMessage!,
      { apiRoot: throwingApiRoot(), dabus: dabus as never },
      ''
    );

    expect(dabus.deleteCategory).toHaveBeenCalledWith('localized-name');
    expect(dabus.deleteInventorySource).toHaveBeenCalledWith('channel-id');
  });
});

describe('Deletion message synchronization', () => {
  it('deletes a ProductDeleted product without fetching it', async () => {
    const message = parseSyncMessage({
      notificationType: 'Message',
      type: 'ProductDeleted',
      resource: { typeId: 'product', id: 'product-id' },
      resourceUserProvidedIdentifiers: { sku: 'deleted-sku' },
    });

    await expect(
      routeSync(
        message!,
        { apiRoot: throwingApiRoot(), dabus: dabus as never },
        ''
      )
    ).resolves.toBe('deleted');
    expect(dabus.deleteProduct).toHaveBeenCalledWith('deleted-sku');
  });

  it('uses the deleted Customer email from the message', async () => {
    const message = parseSyncMessage({
      notificationType: 'Message',
      type: 'CustomerDeleted',
      resource: { typeId: 'customer', id: 'customer-id' },
      resourceUserProvidedIdentifiers: { key: 'customer-key' },
      email: 'deleted@example.com',
    });

    await routeSync(
      message!,
      { apiRoot: throwingApiRoot(), dabus: dabus as never },
      ''
    );
    expect(dabus.deleteCustomer).toHaveBeenCalledWith('deleted@example.com');
  });

  it('fetches an unpublished product and deletes by master variant SKU', async () => {
    const execute = jest.fn().mockResolvedValue({
      body: {
        masterData: {
          current: { masterVariant: { sku: 'published-sku' } },
          staged: { masterVariant: { sku: 'staged-sku' } },
        },
      },
    });
    const get = jest.fn(() => ({ execute }));
    const withId = jest.fn(() => ({ get }));
    const products = jest.fn(() => ({ withId }));
    const message = parseSyncMessage({
      notificationType: 'Message',
      type: 'ProductUnpublished',
      resource: { typeId: 'product', id: 'product-id' },
      resourceUserProvidedIdentifiers: { sku: 'fallback-sku' },
    });

    await expect(
      routeSync(
        message!,
        {
          apiRoot: { products } as never,
          dabus: dabus as never,
        },
        ''
      )
    ).resolves.toBe('deleted');

    expect(withId).toHaveBeenCalledWith({ ID: 'product-id' });
    expect(get).toHaveBeenCalledTimes(1);
    expect(dabus.deleteProduct).toHaveBeenCalledWith('published-sku');
  });

  it('falls back to identifiers when an unpublished product is not found', async () => {
    const execute = jest.fn().mockRejectedValue({ statusCode: 404 });
    const message = parseSyncMessage({
      notificationType: 'Message',
      type: 'ProductUnpublished',
      resource: { typeId: 'product', id: 'product-id' },
      resourceUserProvidedIdentifiers: { key: 'product-key' },
    });

    await routeSync(
      message!,
      {
        apiRoot: {
          products: () => ({
            withId: () => ({ get: () => ({ execute }) }),
          }),
        } as never,
        dabus: dabus as never,
      },
      ''
    );

    expect(dabus.deleteProduct).toHaveBeenCalledWith('product-key');
  });
});
