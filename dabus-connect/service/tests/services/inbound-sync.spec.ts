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

  it('sets Company associates and status from a Dabus payload', async () => {
    const current = {
      id: 'business-unit-1',
      version: 2,
      custom: { type: { id: 'existing-type' }, fields: {} },
    };
    const companyGet = jest.fn(() => ({
      execute: jest.fn().mockResolvedValue({ body: current }),
    }));
    const companyPost = created({ ...current, version: 3 });
    const withEmail = jest.fn(() => ({
      get: () => ({
        execute: jest.fn().mockResolvedValue({
          body: { id: '2f81f2f5-c8ce-4b6d-8e7c-2f5a4b7b7f22' },
        }),
      }),
    }));

    await upsertInbound({
      businessUnits: () => ({
        withKey: () => ({ get: companyGet, post: companyPost }),
      }),
      customers: () => ({ withEmail }),
      types: () => ({
        withId: () => ({
          get: () => ({
            execute: jest.fn().mockResolvedValue({
              body: {
                id: 'existing-type',
                fieldDefinitions: [
                  { name: 'lastUpdatedBy' },
                  { name: 'dabusSyncStatus' },
                ],
              },
            }),
          }),
        }),
      }),
    } as never, {
      identifier: 'acme',
      name: 'Acme',
      email: 'company@acme.test',
      status: 'Inactive',
      associates: [
        {
          customer_id: '3c6b1b72-e6dc-4f78-9e2a-0a8f8d6d0e11',
          email: 'known@acme.test',
          roles: ['buyer'],
        },
        {
          customer_id: 'not-a-uuid',
          email: 'admin@acme.test',
          roles: ['admin', 'approver'],
        },
      ],
    }, 'company');

    expect(withEmail).toHaveBeenCalledWith({ email: 'admin@acme.test' });
    expect(companyPost.mock.calls[0][0].body.actions).toEqual(
      expect.arrayContaining([
        {
          action: 'setAssociates',
          associates: [
            {
              customer: {
                typeId: 'customer',
                id: '3c6b1b72-e6dc-4f78-9e2a-0a8f8d6d0e11',
              },
              associateRoleAssignments: [
                {
                  associateRole: {
                    typeId: 'associate-role',
                    key: 'buyer',
                  },
                  inheritance: 'Enabled',
                },
              ],
            },
            {
              customer: {
                typeId: 'customer',
                id: '2f81f2f5-c8ce-4b6d-8e7c-2f5a4b7b7f22',
              },
              associateRoleAssignments: [
                {
                  associateRole: {
                    typeId: 'associate-role',
                    key: 'admin',
                  },
                  inheritance: 'Enabled',
                },
                {
                  associateRole: {
                    typeId: 'associate-role',
                    key: 'approver',
                  },
                  inheritance: 'Enabled',
                },
              ],
            },
          ],
        },
        { action: 'changeStatus', status: 'Inactive' },
        { action: 'setCustomField', name: 'lastUpdatedBy', value: 'dabus' },
        { action: 'setCustomField', name: 'dabusSyncStatus', value: 'SYNCED' },
      ])
    );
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
    const withKey = jest.fn(() => ({
      get: () => ({
        execute: jest.fn().mockResolvedValue({
          body: { id: 'generic-type', attributes: [] },
        }),
      }),
    }));
    await upsertInbound({
      products: () => ({
        get: () => ({
          execute: jest.fn().mockResolvedValue({ body: { results: [] } }),
        }),
        post,
      }),
      productTypes: () => ({
        withKey,
      }),
    } as never, {
      sku: 'SKU-1', name: 'Product', price: 12.5,
    }, 'product');
    expect(post).toHaveBeenCalled();
    expect(withKey).toHaveBeenCalledWith({ key: 'generic-product' });
    expect(post.mock.calls[0][0].body).toMatchObject({
      productType: { id: 'generic-type' },
    });
  });

  it('adds an attribute to the Product Type', async () => {
    const post = created();
    const withKey = jest.fn(() => ({
      get: () => ({
        execute: jest.fn().mockResolvedValue({
          body: { id: 'generic-type', version: 1, attributes: [] },
        }),
      }),
    }));
    await upsertInbound({
      productTypes: () => ({
        withKey,
        withId: () => ({
          get: () => ({
            execute: jest.fn().mockResolvedValue({
              body: { id: 'generic-type', version: 1, attributes: [] },
            }),
          }),
          post,
        }),
      }),
    } as never, { code: 'color', label: 'Color', type: 'text' }, 'attribute');
    expect(post.mock.calls[0][0].body.actions![0].action)
      .toBe('addAttributeDefinition');
    expect(withKey).toHaveBeenCalledWith({ key: 'generic-product' });
  });

  it('falls back to a Product Type without required attributes', async () => {
    const post = created();
    const list = jest.fn().mockResolvedValue({
      body: {
        results: [
          { id: 'required-type', attributes: [{ name: 'color', isRequired: true }] },
          { id: 'generic-type', attributes: [{ name: 'description', isRequired: false }] },
        ],
      },
    });
    await upsertInbound({
      products: () => ({
        get: () => ({
          execute: jest.fn().mockResolvedValue({ body: { results: [] } }),
        }),
        post,
      }),
      productTypes: () => ({
        withKey: () => ({ get: () => ({ execute: missing }) }),
        get: () => ({ execute: list }),
      }),
    } as never, {
      sku: 'SKU-2', name: 'Product', price: 10,
    }, 'product');
    expect(list).toHaveBeenCalled();
    expect(post.mock.calls[0][0].body).toMatchObject({
      productType: { id: 'generic-type' },
    });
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
      products: () => ({
        get: () => ({
          execute: jest.fn().mockResolvedValue({ body: { results: [] } }),
        }),
      }),
      inventory: () => ({
        withKey: () => ({ get: () => ({ execute: missing }) }),
        post,
      }),
    } as never, {
      sku: 'SKU-1', source_code: 'warehouse', quantity: 3,
    }, 'inventory-item');
    expect(post.mock.calls[0][0].body.quantityOnStock).toBe(3);
  });

  it('uses the existing variant SKU casing for inventory entries', async () => {
    const post = created();
    const productGet = jest.fn()
      .mockResolvedValueOnce({ body: { results: [] } })
      .mockResolvedValueOnce({
        body: {
          results: [{
            masterData: {
              current: {
                masterVariant: { sku: 'SKU-002' },
                variants: [],
              },
              staged: {
                masterVariant: { sku: 'SKU-002' },
                variants: [],
              },
            },
          }],
        },
      });
    await upsertInbound({
      products: () => ({
        get: () => ({ execute: productGet }),
      }),
      inventory: () => ({
        withKey: () => ({ get: () => ({ execute: missing }) }),
        post,
      }),
    } as never, {
      sku: 'sku-002', source_code: 'warehouse', quantity: 3,
    }, 'inventory-item');
    expect(post.mock.calls[0][0].body.sku).toBe('SKU-002');
    expect(post.mock.calls[0][0].body.key).toBe('SKU-002-warehouse');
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
