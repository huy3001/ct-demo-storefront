import request from 'supertest';
import app from '../../src/app';
import { upsertInbound } from '../../src/services/inbound-sync';

jest.mock('../../src/utils/config.utils');
jest.mock('../../src/clients/commercetools', () => ({
  createApiRoot: jest.fn(() => ({ apiRoot: true })),
}));
jest.mock('../../src/services/inbound-sync', () => {
  const actual = jest.requireActual('../../src/services/inbound-sync');
  return { ...actual, upsertInbound: jest.fn() };
});

describe('simulated inbound domains', () => {
  beforeAll(() => {
    process.env.SKIP_MC_AUTH = 'true';
  });

  it.each([
    ['Order', 'order', { order_number: 'O-1', status: 'pending' }],
    ['Category', 'category', { code: 'c', name: 'Category' }],
    ['Company', 'company', { identifier: 'acme', name: 'Acme', email: 'a@e.test' }],
    ['Customer', 'customer', { identifier: 'c-1', email: 'c@e.test', first_name: 'C' }],
    ['Product', 'product', { sku: 'SKU-1', name: 'Product', price: 1 }],
    ['Attribute', 'attribute', { code: 'color', type: 'text' }],
    ['Inventory Source', 'inventory-source', { code: 'warehouse', enabled: true }],
    ['Inventory Item', 'inventory-item', { sku: 'SKU-1', source_code: 'warehouse', quantity: 1 }],
  ] as const)('routes %s to the %s upsert', async (endpoint, entity, body) => {
    jest.mocked(upsertInbound).mockResolvedValue({
      entity,
      outcome: 'created',
      resource: { id: 'ct-id' },
    });
    await request(app)
      .post('/service/api/dabus/simulate-webhook')
      .send({ endpoint, method: 'POST', command: `Create ${endpoint}`, body })
      .expect(200);
    expect(upsertInbound).toHaveBeenCalledWith({ apiRoot: true }, body, entity);
  });
});
