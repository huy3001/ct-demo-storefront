import { createApiRoot } from '../client/create.client';
import { Config } from '../interfaces/config.interface';
import {
  createOrderSubscription,
  ensureOrderSyncCustomType,
} from './actions';
import { readConfiguration } from '../utils/config.utils';

async function postDeploy(config: Config): Promise<void> {
  const apiRoot = createApiRoot();
  await ensureOrderSyncCustomType(apiRoot);
  await createOrderSubscription(apiRoot, config);
}

run().catch((error: unknown) => {
  const details =
    typeof error === 'object' && error !== null
      ? (error as { body?: unknown; message?: unknown })
      : undefined;
  console.error(JSON.stringify(details?.body || details?.message || error));
  process.exitCode = 1;
});

async function run(): Promise<void> {
  const config = readConfiguration();
  await postDeploy(config);
}
