import { getDabusJobs } from '../../src/services/dabusJobs.service';

function createClient() {
  return {
    searchOrders: jest.fn(async () => [
      { orderNumber: 'o1', createdAt: '2026-11-20T09:00:00.000Z' },
    ]),
    searchCategories: jest.fn(async () => [
      { code: 'category-1', updatedAt: '2026-11-20T10:00:00.000Z' },
    ]),
    searchCompanies: jest.fn(async () => []),
    searchCustomers: jest.fn(async () => [
      { email: 'ada@example.com', updated_at: '2026-11-20T10:30:00.000Z' },
    ]),
    searchProducts: jest.fn(async () => [
      { sku: 'one', updatedAt: '2026-11-20T10:00:00.000Z' },
      { sku: 'two', updatedAt: '2026-11-20T12:00:00.000Z' },
    ]),
    searchAttributes: jest.fn(async () => [
      { code: 'color', updatedAt: '2026-11-20T11:00:00.000Z' },
    ]),
    searchInventorySources: jest.fn(async () => []),
    searchInventoryItems: jest.fn(async () => []),
  };
}

describe('getDabusJobs', () => {
  it('queries all repositories and derives past jobs in parallel', async () => {
    const client = createClient();
    const response = await getDabusJobs({
      client,
      now: new Date('2026-11-20T12:10:00.000Z'),
    });

    expect(client.searchOrders).toHaveBeenCalledTimes(1);
    expect(client.searchCategories).toHaveBeenCalledTimes(1);
    expect(client.searchCompanies).toHaveBeenCalledTimes(1);
    expect(client.searchCustomers).toHaveBeenCalledTimes(1);
    expect(client.searchProducts).toHaveBeenCalledTimes(1);
    expect(client.searchAttributes).toHaveBeenCalledTimes(1);
    expect(client.searchInventorySources).toHaveBeenCalledTimes(1);
    expect(client.searchInventoryItems).toHaveBeenCalledTimes(1);
    expect(response.pastJobs).toEqual([
      expect.objectContaining({
        id: 'order-sync',
        status: 'SUCCESS',
        lastRunAt: '2026-11-20T09:00:00.000Z',
      }),
      expect.objectContaining({
        id: 'category-sync',
        status: 'SUCCESS',
      }),
      expect.objectContaining({
        id: 'company-sync',
        status: 'NO_DATA',
        recordsObserved: 0,
        lastRunAt: null,
      }),
      expect.objectContaining({
        id: 'customer-sync',
        status: 'SUCCESS',
        lastRunAt: '2026-11-20T10:30:00.000Z',
      }),
      expect.objectContaining({
        id: 'product-master-sync',
        status: 'SUCCESS',
        recordsObserved: 2,
        lastRunAt: '2026-11-20T12:00:00.000Z',
      }),
      expect.objectContaining({
        id: 'attribute-sync',
        status: 'SUCCESS',
      }),
      expect.objectContaining({
        id: 'inventory-source-sync',
        status: 'NO_DATA',
      }),
      expect.objectContaining({
        id: 'inventory-stock-sync',
        status: 'NO_DATA',
      }),
    ]);
  });

  it('isolates a failed repository search', async () => {
    const client = createClient();
    client.searchOrders = jest.fn(async () => {
      throw new Error('Dabus unavailable');
    });

    const response = await getDabusJobs({
      client,
      now: new Date('2026-11-20T12:10:00.000Z'),
    });
    expect(
      response.pastJobs.find((job) => job.entityType === 'orders')
    ).toEqual(
      expect.objectContaining({
        status: 'FAILED',
        recordsObserved: 0,
        errorMessage: 'Dabus unavailable',
      })
    );
    expect(
      response.pastJobs.find((job) => job.entityType === 'products')?.status
    ).toBe('SUCCESS');
  });

  it('isolates a synchronously thrown repository error', async () => {
    const client = createClient();
    client.searchOrders = jest.fn(() => {
      throw new Error('Synchronous failure');
    });

    const response = await getDabusJobs({ client });
    expect(
      response.pastJobs.find((job) => job.entityType === 'orders')
    ).toEqual(
      expect.objectContaining({
        status: 'FAILED',
        lastRunAt: null,
        recordsObserved: 0,
        errorMessage: 'Synchronous failure',
      })
    );
    expect(client.searchCustomers).toHaveBeenCalledTimes(1);
  });

  it.each([
    '',
    '{',
    '{}',
    JSON.stringify([
      {
        id: 'invalid',
        jobName: 'Invalid',
        cronExpression: 'not a cron',
        scheduleLabel: 'Invalid',
        enabled: false,
      },
    ]),
  ])(
    'falls back to default schedules for invalid input %s',
    async (schedulesJson) => {
      const warning = jest
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);
      try {
        const response = await getDabusJobs({
          client: createClient(),
          now: new Date('2026-11-20T12:10:00.000Z'),
          schedulesJson,
        });
        expect(response.upcomingJobs.map((job) => job.id)).toEqual([
          'order-sync',
          'category-sync',
          'company-sync',
          'customer-sync',
          'product-master-sync',
          'attribute-sync',
          'inventory-source-sync',
          'inventory-stock-sync',
        ]);
        expect(response.upcomingJobs[0].nextRunAt).toBe(
          '2026-11-20T12:15:00.000Z'
        );
        expect(warning).toHaveBeenCalledWith(
          expect.stringContaining('using default schedules')
        );
      } finally {
        warning.mockRestore();
      }
    }
  );

  it('isolates errors while interpreting a repository result', async () => {
    const client = createClient();
    client.searchProducts.mockResolvedValue([
      {
        sku: 'broken',
        get updatedAt(): string {
          throw new Error('Invalid timestamp');
        },
      },
    ]);
    const response = await getDabusJobs({ client });
    expect(response.pastJobs[4]).toMatchObject({
      status: 'FAILED',
      errorMessage: 'Invalid timestamp',
      lastRunAt: null,
      recordsObserved: 0,
    });
    expect(response.pastJobs[0].status).toBe('SUCCESS');
  });

  it('calculates the next UTC run from configured cron schedules', async () => {
    const response = await getDabusJobs({
      client: createClient(),
      now: new Date('2026-11-20T12:10:00.000Z'),
      schedulesJson: JSON.stringify([
        {
          id: 'inventory',
          jobName: 'Inventory Stock Sync',
          cronExpression: '*/15 * * * *',
          scheduleLabel: 'Every 15 minutes',
          enabled: true,
        },
        {
          id: 'disabled',
          jobName: 'Disabled Sync',
          cronExpression: '* * * * *',
          scheduleLabel: 'Every minute',
          enabled: false,
        },
      ]),
    });

    expect(response.upcomingJobs).toEqual([
      {
        id: 'inventory',
        jobName: 'Inventory Stock Sync',
        cronExpression: '*/15 * * * *',
        scheduleLabel: 'Every 15 minutes',
        enabled: true,
        nextRunAt: '2026-11-20T12:15:00.000Z',
      },
    ]);
  });
});
