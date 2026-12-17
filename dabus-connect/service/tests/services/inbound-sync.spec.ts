import { upsertInbound } from '../../src/services/inbound-sync';

const missing = () => Promise.reject({ statusCode: 404 });
const created = (body: unknown = { id: 'ct-id' }) =>
  jest.fn((_request: {
    body: Record<string, unknown> & {
      custom?: { fields?: Record<string, unknown> };
      actions?: Array<{ action: string }>;
    };
  }) => ({ execute: jest.fn().mockResolvedValue({ body }) }));

describe('inbound commercetools upserts', () => {
  it('updates a category and preserves its existing Custom Type', async () => {
    const current = {
      id: 'category-1',
      version: 2,
      custom: { type: { id: 'existing-type' }, fields: { owner: 'merchant' } },
    };
    const categoryGet = jest.fn(() => ({
      execute: jest.fn().mockResolvedValue({ body: current }),
    }));
    const categoryPost = created({ ...current, version: 3 });
    const typePost = created({ id: 'existing-type', version: 3 });
    await upsertInbound({
      categories: () => ({
        withKey: () => ({ get: categoryGet, post: categoryPost }),
      }),
      types: () => ({
        withId: () => ({
          get: () => ({
            execute: jest.fn().mockResolvedValue({
              body: {
                id: 'existing-type', version: 2, fieldDefinitions: [
                  { name: 'owner' },
                ],
              },
            }),
          }),
          post: typePost,
        }),
      }),
    } as never, { code: 'shoes', name: 'Shoes updated' }, 'category');
    expect(typePost.mock.calls[0][0].body.actions).toHaveLength(2);
    expect(categoryPost.mock.calls[0][0].body.actions).toEqual(
      expect.arrayContaining([
        { action: 'setCustomField', name: 'lastUpdatedBy', value: 'dabus' },
        { action: 'setCustomField', name: 'dabusSyncStatus', value: 'SYNCED' },
      ])
    );
  });

  it('creates a category with sync metadata', async () => {
    const post = created();
    const root = {
      categories: () => ({
        withKey: () => ({ get: () => ({ execute: missing }) }),
        post,
      }),
    };
    const result = await upsertInbound(
      root as never,
      { code: 'shoes', name: 'Shoes' },
      'category'
    );
    expect(result.outcome).toBe('created');
    expect(post.mock.calls[0][0].body.custom!.fields).toEqual({
      lastUpdatedBy: 'dabus', dabusSyncStatus: 'SYNCED',
    });
  });

  it('creates a company', async () => {
    const post = created();
    const result = await upsertInbound({
      businessUnits: () => ({
        withKey: () => ({ get: () => ({ execute: missing }) }),
        post,
      }),
    } as never, {
      identifier: 'acme', name: 'Acme', email: 'a@e.test',
    }, 'company');
    expect(result.outcome).toBe('created');
    expect(post).toHaveBeenCalled();
  });

  it('creates a customer with a generated password', async () => {
    const post = created({ customer: { id: 'customer-1' } });
    await upsertInbound({
      customers: () => ({
        get: () => ({
          execute: jest.fn().mockResolvedValue({ body: { results: [] } }),
        }),
        post,
      }),
    } as never, {
      identifier: 'external', email: 'c@e.test',
      first_name: 'C', last_name: 'Customer',
    }, 'customer');
    expect(post.mock.calls[0][0].body.password).toHaveLength(43);
  });

  it('creates a product using a resolved Product Type', async () => {
    const post = created();
    await upsertInbound({
      products: () => ({
        get: () => ({
          execute: jest.fn().mockResolvedValue({ body: { results: [] } }),
        }),
        post,
      }),
      productTypes: () => ({
        get: () => ({
          execute: jest.fn().mockResolvedValue({
            body: { results: [{ id: 'type-1', attributes: [] }] },
          }),
        }),
      }),
    } as never, {
      sku: 'SKU-1', name: 'Product', price: 12.5,
    }, 'product');
    expect(post).toHaveBeenCalled();
  });

  it('adds an attribute to the Product Type', async () => {
    const post = created();
    await upsertInbound({
      productTypes: () => ({
        get: () => ({
          execute: jest.fn().mockResolvedValue({
            body: { results: [{ id: 'type-1', version: 1, attributes: [] }] },
          }),
        }),
        withId: () => ({
          get: () => ({
            execute: jest.fn().mockResolvedValue({
              body: { id: 'type-1', version: 1, attributes: [] },
            }),
          }),
          post,
        }),
      }),
    } as never, { code: 'color', label: 'Color', type: 'text' }, 'attribute');
    expect(post.mock.calls[0][0].body.actions![0].action)
      .toBe('addAttributeDefinition');
  });

  it('creates an inventory source with sync metadata', async () => {
    const post = created();
    await upsertInbound({
      channels: () => ({
        withKey: () => ({ get: () => ({ execute: missing }) }),
        post,
      }),
    } as never, {
      code: 'warehouse', name: 'Warehouse', country_id: 'US',
    }, 'inventory-source');
    expect(post.mock.calls[0][0].body.custom!.fields!.lastUpdatedBy).toBe('dabus');
  });

  it('creates an inventory item with sync metadata', async () => {
    const post = created();
    await upsertInbound({
      inventory: () => ({
        withKey: () => ({ get: () => ({ execute: missing }) }),
        post,
      }),
    } as never, {
      sku: 'SKU-1', source_code: 'warehouse', quantity: 3,
    }, 'inventory-item');
    expect(post.mock.calls[0][0].body.quantityOnStock).toBe(3);
  });

  it('imports an order with sync metadata', async () => {
    const post = created();
    await upsertInbound({
      orders: () => ({
        withOrderNumber: () => ({ get: () => ({ execute: missing }) }),
        importOrder: () => ({ post }),
      }),
    } as never, {
      order_number: 'O-1', status: 'pending', total: 10,
      customer: { identifier: '', email: 'c@e.test' },
    }, 'order');
    expect(post.mock.calls[0][0].body.custom!.fields).toEqual({
      lastUpdatedBy: 'dabus', dabusSyncStatus: 'SYNCED',
    });
  });
});
