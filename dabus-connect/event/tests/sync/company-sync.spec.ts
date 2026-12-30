import { routeSync } from '../../src/sync/router';

jest.mock('../../src/utils/logger.utils', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

it.each([
  'BusinessUnitAssociateAdded',
  'BusinessUnitAssociateRemoved',
] as const)('maps expanded associates for %s', async (type) => {
  const company = {
    id: 'business-unit-1',
    key: 'acme',
    name: 'Acme',
    contactEmail: 'company@acme.test',
    status: 'Active',
    associates: [
      {
        customer: {
          typeId: 'customer',
          id: 'customer-1',
          obj: { id: 'customer-1', email: 'buyer@acme.test' },
        },
        associateRoleAssignments: [
          {
            associateRole: { typeId: 'associate-role', key: 'buyer' },
            inheritance: 'Enabled',
          },
        ],
      },
    ],
  };
  const get = jest.fn(() => ({
    execute: jest.fn().mockResolvedValue({ body: company }),
  }));
  const upsertCompany = jest.fn().mockResolvedValue(undefined);

  await expect(
    routeSync(
      {
        type,
        notificationType: 'Message',
        resource: { typeId: 'business-unit', id: company.id },
      },
      {
        apiRoot: {
          businessUnits: () => ({ withId: () => ({ get }) }),
        } as never,
        dabus: { upsertCompany } as never,
      },
      'commercetools'
    )
  ).resolves.toBe('synced');

  expect(get).toHaveBeenCalledWith({
    queryArgs: { expand: ['associates[*].customer'] },
  });
  expect(upsertCompany).toHaveBeenCalledWith({
    identifier: 'acme',
    name: 'Acme',
    email: 'company@acme.test',
    status: 'Active',
    associates: [
      {
        email: 'buyer@acme.test',
        customer_id: 'customer-1',
        roles: ['buyer'],
        inheritance: 'Enabled',
      },
    ],
  });
});
