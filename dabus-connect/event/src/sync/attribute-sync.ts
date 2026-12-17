import { mapAttribute } from '../mappers/attribute-mapper';
import { OutboundDependencies, shouldSkip } from './outbound-common';
import type { SyncOutcome } from './order-sync';

export async function syncAttributes(
  id: string,
  { apiRoot, dabus }: OutboundDependencies
): Promise<SyncOutcome> {
  const { body: productType } = await apiRoot.productTypes().withId({ ID: id }).get().execute();
  if (shouldSkip('product-type', productType)) return 'skipped';
  for (const attribute of productType.attributes ?? []) {
    await dabus.upsertAttribute(mapAttribute(attribute));
  }
  return 'synced';
}
