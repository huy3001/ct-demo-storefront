import type { ByProjectKeyRequestBuilder } from '@commercetools/platform-sdk/dist/declarations/src/generated/client/by-project-key-request-builder';
import type { DabusClient } from '../clients/dabus';
import { logger } from '../utils/logger.utils';
import type { SyncOutcome } from './order-sync';

export interface OutboundDependencies {
  apiRoot: ByProjectKeyRequestBuilder;
  dabus: DabusClient;
}

export function shouldSkip(
  resourceType: string,
  resource: {
    id: string;
    custom?: { fields?: Record<string, unknown> };
    lastModifiedBy?: { clientId?: string };
  }
): boolean {
  const syncClientId = process.env.CTP_DABUS_CLIENT_ID?.trim();
  const writtenBySyncClient = Boolean(
    syncClientId && resource.lastModifiedBy?.clientId === syncClientId
  );
  const markerWrite =
    resource.custom?.fields?.lastUpdatedBy === 'dabus' &&
    (!syncClientId || writtenBySyncClient);
  const connectorWrite = markerWrite || writtenBySyncClient;
  if (!connectorWrite) return false;
  logger.info(`Skipping ${resourceType} ${resource.id}: lastUpdatedBy is dabus`);
  return true;
}

export function syncResult(
  resourceType: string,
  resourceId: string,
  skipped: boolean
): SyncOutcome {
  logger.info(`${resourceType} ${resourceId}: ${skipped ? 'skipped' : 'synced'}`);
  return skipped ? 'skipped' : 'synced';
}
