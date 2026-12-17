import { mapInventoryEntry } from '../mappers/inventory-entry-mapper';
import { OutboundDependencies, shouldSkip } from './outbound-common';
import type { SyncOutcome } from './order-sync';

export async function syncInventoryEntry(
  id: string,
  { apiRoot, dabus }: OutboundDependencies
): Promise<SyncOutcome> {
  const { body: entry } = await apiRoot
    .inventory()
    .withId({ ID: id })
    .get({ queryArgs: { expand: 'supplyChannel' } })
    .execute();
  if (shouldSkip('inventory-entry', entry)) return 'skipped';
  await dabus.upsertInventoryItem(mapInventoryEntry(entry));
  return 'synced';
}
