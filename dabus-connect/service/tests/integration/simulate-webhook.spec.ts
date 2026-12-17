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

describe('POST /service/api/dabus/simulate-webhook', () => {
  beforeAll(() => {
    process.env.SKIP_MC_AUTH = 'true';
  });

  it('shares the webhook upsert for legacy entity simulation', async () => {
    jest.mocked(upsertInbound).mockResolvedValue({
      entity: 'category', outcome: 'updated', resource: { id: 'category-1' },
    });
    const body = { code: 'shoes', name: 'Shoes' };
    const response = await request(app)
      .post('/service/api/dabus/simulate-webhook')
      .send({
        method: 'POST',
        endpoint: 'Category',
        command: 'Create Category',
        body,
      });
    expect(response.status).toBe(200);
    expect(upsertInbound).toHaveBeenCalledWith(
      { apiRoot: true },
      body,
      'category'
    );
  });

  it('supports direct webhook payloads', async () => {
    jest.mocked(upsertInbound).mockResolvedValue({
      entity: 'customer', outcome: 'created', resource: { id: 'customer-1' },
    });
    const body = { entity: 'customer', email: 'c@e.test', first_name: 'C' };
    await request(app)
      .post('/service/api/dabus/simulate-webhook')
      .send(body)
      .expect(200);
    expect(upsertInbound).toHaveBeenCalledWith(
      { apiRoot: true },
      body,
      'customer'
    );
  });
});
