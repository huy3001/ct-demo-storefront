import { mapCustomer } from '../mappers/customer-mapper';
import { OutboundDependencies, shouldSkip } from './outbound-common';
import type { SyncOutcome } from './order-sync';

export async function syncCustomer(
  id: string,
  { apiRoot, dabus }: OutboundDependencies
): Promise<SyncOutcome> {
  const { body: customer } = await apiRoot.customers().withId({ ID: id }).get().execute();
  if (shouldSkip('customer', customer)) return 'skipped';
  await dabus.upsertCustomer(mapCustomer(customer));
  return 'synced';
}
