import { ensureOrderSyncCustomType } from '../../src/connector/actions';

it('creates sync metadata for every customizable domain', async () => {
  const post = jest.fn(() => ({
    execute: jest.fn().mockResolvedValue({}),
  }));
  const apiRoot = {
    types: () => ({
      get: () => ({
        execute: jest.fn().mockResolvedValue({ body: { results: [] } }),
      }),
      post,
    }),
  };

  await ensureOrderSyncCustomType(apiRoot as never);
  expect(post).toHaveBeenCalledWith({
    body: expect.objectContaining({
      key: 'dabus-sync-metadata',
      resourceTypeIds: [
        'order',
        'category',
        'business-unit',
        'customer',
        'channel',
        'inventory-entry',
      ],
    }),
  });
});
