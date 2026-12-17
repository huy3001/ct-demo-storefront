import { mapProduct } from '../mappers/product-mapper';
import { OutboundDependencies, shouldSkip } from './outbound-common';
import type { SyncOutcome } from './order-sync';

export async function syncProduct(
  id: string,
  { apiRoot, dabus }: OutboundDependencies
): Promise<SyncOutcome> {
  const { body: product } = await apiRoot.products().withId({ ID: id }).get().execute();
  if (shouldSkip('product', product)) return 'skipped';
  await dabus.upsertProduct(mapProduct(product));
  return 'synced';
}
