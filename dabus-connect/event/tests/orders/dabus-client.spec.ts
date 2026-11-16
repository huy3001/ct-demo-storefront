import { DabusClient } from '../../src/orders/dabus-client';
import type { DabusOrder } from '../../src/orders/map-order';

const config = {
  apiUrl: 'https://api.example.test/v1/sandbox/system',
  tokenUrl: 'https://auth.example.test/token',
  clientId: 'client',
  clientSecret: 'secret',
};
const order = { order_number: 'a/b' } as DabusOrder;

describe('DaBus order creation', () => {
  afterEach(() => jest.restoreAllMocks());

  it('does not create an order that already exists', async () => {
    const fetchMock = jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'token' })))
      .mockResolvedValueOnce(new Response('{}'));
    await new DabusClient(config).createOrder(order);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe(`${config.apiUrl}/order/a%2Fb`);
  });

  it('creates a missing order and surfaces errors', async () => {
    jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'token' })))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(new DabusClient(config).createOrder(order))
      .rejects.toThrow('DaBus order creation failed: 503');
  });

  it('accepts a duplicate only after confirming the order exists', async () => {
    jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'token' })))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(new Response('{}'));
    await expect(new DabusClient(config).createOrder(order)).resolves.toBeUndefined();
  });
});
