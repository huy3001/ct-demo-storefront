import request from 'supertest';
import app from '../../src/app';
import { detectInboundEntity, upsertInbound } from '../../src/services/inbound-sync';

jest.mock('../../src/utils/config.utils');
jest.mock('../../src/clients/commercetools', () => ({
  createApiRoot: jest.fn(() => ({ apiRoot: true })),
}));
jest.mock('../../src/services/inbound-sync', () => {
  const actual = jest.requireActual('../../src/services/inbound-sync');
  return { ...actual, upsertInbound: jest.fn() };
});

describe('POST /service/webhooks/dabus', () => {
  const secret = 'webhook-secret';

  beforeEach(() => {
    process.env.DABUS_WEBHOOK_SECRET = secret;
    jest.mocked(upsertInbound).mockResolvedValue({
      entity: 'order',
      outcome: 'created',
      resource: { id: 'ct-id' },
    });
  });

  it('keeps webhook secret verification', async () => {
    await request(app).post('/service/webhooks/dabus').send({}).expect(401);
    expect(upsertInbound).not.toHaveBeenCalled();
  });

  it.each([
    ['order', { order_number: 'O-1' }],
    ['category', { parent_code: 'root', code: 'shoes', name: 'Shoes' }],
    ['company', { entity: 'company', identifier: 'acme', name: 'Acme', email: 'a@e.test' }],
    ['customer', { email: 'c@e.test', first_name: 'C' }],
    ['product', { sku: 'SKU-1', price: 10, name: 'Product' }],
    ['attribute', { code: 'color', type: 'text' }],
    ['inventory-source', { code: 'warehouse', contact_name: 'Team' }],
    ['inventory-item', { sku: 'SKU-1', source_code: 'warehouse', quantity: 3 }],
  ] as const)('upserts an inbound %s webhook', async (entity, payload) => {
    jest.mocked(upsertInbound).mockResolvedValue({
      entity, outcome: 'updated', resource: { id: 'ct-id' },
    });
    await request(app)
      .post('/service/webhooks/dabus')
      .set('x-dabus-webhook-secret', secret)
      .send(payload)
      .expect(204);
    expect(upsertInbound).toHaveBeenCalledWith({ apiRoot: true }, payload);
  });

  it.each([
    [{ order_number: 'O-1' }, 'order'],
    [{ parent_code: 'root', code: 'shoes' }, 'category'],
    [{ identifier: 'acme', name: 'Acme', email: 'a@e.test' }, 'company'],
    [{ email: 'c@e.test', first_name: 'C' }, 'customer'],
    [{ sku: 'SKU-1', price: 1 }, 'product'],
    [{ code: 'color', type: 'text' }, 'attribute'],
    [{ code: 'warehouse', country_id: 'US' }, 'inventory-source'],
    [{ sku: 'SKU-1', quantity: 2 }, 'inventory-item'],
  ] as const)('auto-detects %s', (payload, entity) => {
    expect(detectInboundEntity(payload)).toBe(entity);
  });
});
