import { mapCompany } from '../mappers/company-mapper';
import { OutboundDependencies, shouldSkip } from './outbound-common';
import type { SyncOutcome } from './order-sync';

export async function syncCompany(
  id: string,
  { apiRoot, dabus }: OutboundDependencies
): Promise<SyncOutcome> {
  const { body: company } = await apiRoot.businessUnits().withId({ ID: id }).get().execute();
  if (shouldSkip('business-unit', company)) return 'skipped';
  await dabus.upsertCompany(mapCompany(company));
  return 'synced';
}
