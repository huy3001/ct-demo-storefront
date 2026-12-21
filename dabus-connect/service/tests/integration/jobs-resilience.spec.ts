import request from 'supertest';
import app from '../../src/app';
import { DabusJobsClient, getDabusClient } from '../../src/clients/dabus';

jest.mock('../../src/utils/config.utils');
jest.mock('../../src/clients/dabus', () => {
  const actual = jest.requireActual('../../src/clients/dabus');
  return { ...actual, getDabusClient: jest.fn() };
});

describe('jobs endpoint resilience', () => {
  const originalSkipAuth = process.env.SKIP_MC_AUTH;
  const originalSchedules = process.env.DABUS_JOB_SCHEDULES_JSON;
  const originalClientId = process.env.DABUS_CLIENT_ID;
  let warning: jest.SpyInstance;

  beforeEach(() => {
    process.env.SKIP_MC_AUTH = 'true';
    delete process.env.DABUS_JOB_SCHEDULES_JSON;
    jest.mocked(getDabusClient).mockReset();
    warning = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warning.mockRestore();
    if (originalSkipAuth === undefined) delete process.env.SKIP_MC_AUTH;
    else process.env.SKIP_MC_AUTH = originalSkipAuth;
    if (originalSchedules === undefined)
      delete process.env.DABUS_JOB_SCHEDULES_JSON;
    else process.env.DABUS_JOB_SCHEDULES_JSON = originalSchedules;
    if (originalClientId === undefined) delete process.env.DABUS_CLIENT_ID;
    else process.env.DABUS_CLIENT_ID = originalClientId;
  });

  function expectFailedJobs(
    body: {
      pastJobs: Array<{
        status: string;
        errorMessage: string;
        lastRunAt: string | null;
        recordsObserved: number;
      }>;
      upcomingJobs: Array<{ id: string }>;
    },
    message: string
  ) {
    expect(body.pastJobs).toHaveLength(8);
    for (const job of body.pastJobs) {
      expect(job).toMatchObject({
        status: 'FAILED',
        errorMessage: message,
        lastRunAt: null,
        recordsObserved: 0,
      });
    }
    expect(body.upcomingJobs.map((job) => job.id)).toEqual([
      'order-sync',
      'category-sync',
      'company-sync',
      'customer-sync',
      'product-master-sync',
      'attribute-sync',
      'inventory-source-sync',
      'inventory-stock-sync',
    ]);
  }

  it('returns failed jobs when client initialization fails', async () => {
    delete process.env.DABUS_CLIENT_ID;
    const actual: typeof import('../../src/clients/dabus') = jest.requireActual(
      '../../src/clients/dabus'
    );
    jest.mocked(getDabusClient).mockImplementation(actual.getDabusClient);
    const response = await request(app).get('/service/api/dabus/jobs');
    expect(response.status).toBe(200);
    expectFailedJobs(
      response.body,
      'Missing Dabus client configuration: DABUS_CLIENT_ID, DABUS_CLIENT_SECRET and DABUS_AUTH_URL are required'
    );
  });

  it('returns failed jobs when repository responses omit their arrays', async () => {
    const fetcher = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockImplementation(async () => new Response('{}', { status: 200 }));
    jest.mocked(getDabusClient).mockReturnValue(
      new DabusJobsClient(
        {
          baseUrl: 'https://dabus.example',
          authUrl: 'local-bypass',
          clientId: 'test-client',
          clientSecret: 'test-secret',
        },
        fetcher
      )
    );
    const response = await request(app).get('/service/api/dabus/jobs');
    expect(response.status).toBe(200);
    expect(response.body.pastJobs).toHaveLength(8);
    expect(response.body.pastJobs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityType: 'orders',
          status: 'FAILED',
          errorMessage: expect.stringContaining('orders array'),
        }),
        expect.objectContaining({
          entityType: 'categories',
          status: 'FAILED',
          errorMessage: expect.stringContaining('categories array'),
        }),
        expect.objectContaining({
          entityType: 'companies',
          status: 'FAILED',
          errorMessage: expect.stringContaining('companies array'),
        }),
        expect.objectContaining({
          entityType: 'customers',
          status: 'FAILED',
          errorMessage: expect.stringContaining('customers array'),
        }),
        expect.objectContaining({
          entityType: 'products',
          status: 'FAILED',
          errorMessage: expect.stringContaining('products array'),
        }),
        expect.objectContaining({
          entityType: 'attributes',
          status: 'FAILED',
          errorMessage: expect.stringContaining('attributes array'),
        }),
        expect.objectContaining({
          entityType: 'inventorySources',
          status: 'FAILED',
          errorMessage: expect.stringContaining('inventorySources'),
        }),
        expect.objectContaining({
          entityType: 'inventorySourceItems',
          status: 'FAILED',
          errorMessage: expect.stringContaining('inventorySourceItems'),
        }),
      ])
    );
    expect(response.body.upcomingJobs).toHaveLength(8);
  });

  it('handles direct and data-wrapped bodies while isolating a malformed repository', async () => {
    const bodies: Record<string, unknown> = {
      '/orders': { orders: null },
      '/categories': { categories: [] },
      '/companies': { data: { companies: [] } },
      '/customers': { data: { customers: [] } },
      '/products': { products: [{ updated_at: '2026-11-20T12:00:00Z' }] },
      '/attributes': { attributes: [] },
      '/inventory-sources': { data: { inventory_sources: [] } },
      '/inventory-source/items': { data: { inventory_source_items: [] } },
    };
    const fetcher = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockImplementation(async (input) => {
        const path = new URL(String(input)).pathname;
        return new Response(JSON.stringify(bodies[path]), { status: 200 });
      });
    jest.mocked(getDabusClient).mockReturnValue(
      new DabusJobsClient(
        {
          baseUrl: 'https://dabus.example',
          authUrl: 'local-bypass',
          clientId: 'test-client',
          clientSecret: 'test-secret',
        },
        fetcher
      )
    );
    const response = await request(app).get('/service/api/dabus/jobs');
    expect(response.status).toBe(200);
    expect(response.body.pastJobs).toEqual([
      expect.objectContaining({
        entityType: 'orders',
        status: 'FAILED',
        lastRunAt: null,
        recordsObserved: 0,
      }),
      expect.objectContaining({
        entityType: 'categories',
        status: 'NO_DATA',
        recordsObserved: 0,
      }),
      expect.objectContaining({
        entityType: 'companies',
        status: 'NO_DATA',
      }),
      expect.objectContaining({
        entityType: 'customers',
        status: 'NO_DATA',
      }),
      expect.objectContaining({
        entityType: 'products',
        status: 'SUCCESS',
        recordsObserved: 1,
        lastRunAt: '2026-11-20T12:00:00.000Z',
      }),
      expect.objectContaining({
        entityType: 'attributes',
        status: 'NO_DATA',
      }),
      expect.objectContaining({
        entityType: 'inventorySources',
        status: 'NO_DATA',
      }),
      expect.objectContaining({
        entityType: 'inventorySourceItems',
        status: 'NO_DATA',
      }),
    ]);
    expect(fetcher).toHaveBeenCalledTimes(8);
  });

  it.each([
    '{',
    JSON.stringify([
      { id: 'x', jobName: 'X', cronExpression: 'invalid', scheduleLabel: 'X' },
    ]),
  ])(
    'returns failed jobs and default schedules for a token error and invalid schedule',
    async (schedules) => {
      process.env.DABUS_JOB_SCHEDULES_JSON = schedules;
      const fetcher = jest
        .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
        .mockResolvedValue(new Response(null, { status: 401 }));
      jest.mocked(getDabusClient).mockReturnValue(
        new DabusJobsClient(
          {
            baseUrl: 'https://dabus.example',
            authUrl: 'https://auth.example',
            clientId: 'test-client',
            clientSecret: 'test-secret',
          },
          fetcher
        )
      );
      const response = await request(app).get('/service/api/dabus/jobs');
      expect(response.status).toBe(200);
      expectFailedJobs(response.body, 'Dabus token request failed: 401');
      expect(warning).toHaveBeenCalledWith(
        expect.stringContaining('using default schedules')
      );
      expect(fetcher).toHaveBeenCalled();
    }
  );
});
