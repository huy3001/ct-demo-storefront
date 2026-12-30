import { mapAttribute } from '../../src/mappers/attribute-mapper';
import { mapCategory } from '../../src/mappers/category-mapper';
import { mapCompany } from '../../src/mappers/company-mapper';
import { mapCustomer } from '../../src/mappers/customer-mapper';
import { mapInventoryEntry } from '../../src/mappers/inventory-entry-mapper';
import { mapInventorySource } from '../../src/mappers/inventory-source-mapper';
import { mapProduct } from '../../src/mappers/product-mapper';

describe('outbound domain mappers', () => {
  it('maps Category', () => {
    expect(mapCategory({
      id: 'id', key: 'shoes', name: { 'en-US': 'Shoes' },
      slug: { 'en-US': 'shoes' }, parent: { key: 'fashion' }, orderHint: '0.2',
    } as never)).toEqual({
      code: 'shoes', name: 'Shoes', parentCode: 'fashion', position: 0.2,
    });
  });

  it('maps Company', () => {
    expect(mapCompany({
      id: 'id', key: 'acme', name: 'Acme', contactEmail: 'a@acme.test',
      status: 'Active', associates: [],
    } as never)).toEqual({
      identifier: 'acme',
      name: 'Acme',
      email: 'a@acme.test',
      status: 'Active',
      associates: [],
    });
  });

  it('maps Customer', () => {
    expect(mapCustomer({
      id: 'c-1', key: 'customer-key', email: 'j@e.test',
      firstName: 'Jane', lastName: 'Doe',
    } as never)).toEqual({
      identifier: 'customer-key', email: 'j@e.test',
      firstName: 'Jane', lastName: 'Doe',
    });
  });

  it('maps Product from current data', () => {
    expect(mapProduct({
      id: 'p-1',
      masterData: {
        published: true,
        staged: { name: {}, masterVariant: {} },
        current: {
          name: { 'en-US': 'Product' },
          masterVariant: {
            sku: 'SKU-1',
            prices: [{ value: { centAmount: 1299, currencyCode: 'USD' } }],
          },
        },
      },
    } as never)).toEqual({
      sku: 'SKU-1', name: 'Product', price: 12.99, currency: 'USD',
    });
  });

  it('maps unpublished Product data and falls back to the Product key', () => {
    expect(mapProduct({
      id: 'p-2',
      key: 'product-key',
      masterData: {
        published: false,
        current: { name: {}, masterVariant: {} },
        staged: {
          name: { 'en-US': 'Draft Product' },
          masterVariant: {
            prices: [{ value: { centAmount: 500, currencyCode: 'USD' } }],
          },
        },
      },
    } as never)).toEqual({
      sku: 'product-key',
      name: 'Draft Product',
      price: 5,
      currency: 'USD',
    });
  });

  it('maps Attribute', () => {
    expect(mapAttribute({
      name: 'color', label: { 'en-US': 'Color' }, type: { name: 'text' },
    } as never)).toEqual({ code: 'color', label: 'Color', type: 'text', options: [] });
  });

  it('maps Inventory Source', () => {
    expect(mapInventorySource({
      id: 'ch-1', key: 'warehouse', name: { 'en-US': 'Warehouse' },
      description: { 'en-US': 'Main' },
      address: {
        email: 'stock@example.test', firstName: 'Stock', lastName: 'Team',
        country: 'US', state: 'CA', city: 'LA', streetName: '1 Main',
        postalCode: '90001', phone: '123',
      },
    } as never)).toMatchObject({
      code: 'warehouse', contactName: 'Stock Team', countryId: 'US',
      regionCode: 'CA', street: '1 Main', postcode: '90001',
    });
  });

  it('maps Inventory Entry', () => {
    expect(mapInventoryEntry({
      id: 'i-1', sku: 'SKU-1', quantityOnStock: 8,
      supplyChannel: { obj: { key: 'warehouse' } },
    } as never)).toEqual({ sku: 'SKU-1', sourceCode: 'warehouse', quantity: 8 });
  });
});
