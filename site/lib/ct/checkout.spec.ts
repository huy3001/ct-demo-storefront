import {
  createCheckoutSession,
  createFutureOrderNumber,
} from './checkout';

jest.mock('./auth', () => ({
  fetchClientCredentialsToken: jest.fn().mockResolvedValue({ accessToken: 'token' }),
}));

jest.mock('./env', () => ({
  ctEnv: {
    projectKey: jest.fn(() => 'project-key'),
    checkoutAppKey: jest.fn(() => 'application-key'),
  },
  ctRegion: jest.fn(() => 'europe-west1.gcp'),
}));

describe('[Lib] Checkout order numbers', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    Reflect.deleteProperty(globalThis, 'fetch');
  });

  it('creates unique lowercase order numbers in the required format', () => {
    const first = createFutureOrderNumber('Huy Nguyen');
    const second = createFutureOrderNumber('Huy Nguyen');

    expect(first).toMatch(/^huy-nguyen-order-[a-f0-9]{32}$/);
    expect(second).not.toBe(first);
  });

  it('uses fallbacks when user values are empty', () => {
    expect(createFutureOrderNumber(' --- ')).toMatch(
      /^user-order-[a-f0-9]{32}$/,
    );
  });

  it('sets the future order number while creating the Checkout Session', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'session-id' }),
    } as Response);
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: fetchMock,
    });
    const orderNumber = 'wayfair-huy-order-1234567890';

    await expect(createCheckoutSession('cart-id', orderNumber)).resolves.toEqual({
      sessionId: 'session-id',
      projectKey: 'project-key',
      region: 'europe-west1.gcp',
      orderNumber,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://session.europe-west1.gcp.commercetools.com/project-key/sessions',
      expect.objectContaining({
        body: JSON.stringify({
          cart: { cartRef: { id: 'cart-id' } },
          metadata: {
            applicationKey: 'application-key',
            futureOrderNumber: orderNumber,
          },
        }),
      }),
    );
  });
});
