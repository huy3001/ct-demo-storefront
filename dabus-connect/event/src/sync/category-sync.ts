import { mapCategory } from '../mappers/category-mapper';
import { OutboundDependencies, shouldSkip } from './outbound-common';
import type { SyncOutcome } from './order-sync';

export async function syncCategory(
  id: string,
  { apiRoot, dabus }: OutboundDependencies
): Promise<SyncOutcome> {
  const { body: category } = await apiRoot.categories().withId({ ID: id }).get().execute();
  if (shouldSkip('category', category)) return 'skipped';
  await dabus.upsertCategory(mapCategory(category));
  return 'synced';
}
