import { mapInventorySource } from '../mappers/inventory-source-mapper';
import { OutboundDependencies, shouldSkip } from './outbound-common';
import type { SyncOutcome } from './order-sync';

export async function syncInventorySource(
  id: string,
  { apiRoot, dabus }: OutboundDependencies
): Promise<SyncOutcome> {
  const { body: channel } = await apiRoot.channels().withId({ ID: id }).get().execute();
  if (shouldSkip('channel', channel)) return 'skipped';
  await dabus.upsertInventorySource(mapInventorySource(channel));
  return 'synced';
}
