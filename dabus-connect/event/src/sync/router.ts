import type { SyncOutcome } from './order-sync';
import { syncOrder } from './order-sync';
import { syncCategory } from './category-sync';
import { syncCompany } from './company-sync';
import { syncCustomer } from './customer-sync';
import { syncProduct } from './product-sync';
import { syncAttributes } from './attribute-sync';
import { syncInventorySource } from './inventory-source-sync';
import { syncInventoryEntry } from './inventory-entry-sync';
import type { OutboundDependencies } from './outbound-common';

const SUPPORTED_TYPES = new Set([
  'order',
  'category',
  'business-unit',
  'customer',
  'product',
  'product-type',
  'channel',
  'inventory-entry',
]);

export interface SyncMessage {
  resource: { typeId: string; id: string };
  type?: string;
  notificationType?: 'ResourceCreated' | 'ResourceUpdated';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseSyncMessage(data: unknown): SyncMessage | undefined {
  if (!isRecord(data) || !isRecord(data.resource)) return undefined;
  const typeId = data.resource.typeId;
  const id = data.resource.id;
  const notificationType = data.notificationType;
  if (
    typeof typeId !== 'string' ||
    typeof id !== 'string' ||
    !SUPPORTED_TYPES.has(typeId)
  ) {
    return undefined;
  }
  const isChangeNotification =
    notificationType === 'ResourceCreated' ||
    notificationType === 'ResourceUpdated';
  if (
    isChangeNotification &&
    !['category', 'channel', 'product-type'].includes(typeId)
  ) {
    return undefined;
  }
  return {
    resource: { typeId, id },
    ...(typeof data.type === 'string' ? { type: data.type } : {}),
    ...(isChangeNotification ? { notificationType } : {}),
  };
}

export async function routeSync(
  message: SyncMessage,
  dependencies: OutboundDependencies,
  orderOrigin: string
): Promise<SyncOutcome> {
  const { typeId, id } = message.resource;
  switch (typeId) {
    case 'order':
      return syncOrder(
        {
          type:
            message.type === 'OrderStateChanged'
              ? 'OrderStateChanged'
              : 'OrderCreated',
          orderId: id,
        },
        { ...dependencies, orderOrigin }
      );
    case 'category':
      return syncCategory(id, dependencies);
    case 'business-unit':
      return syncCompany(id, dependencies);
    case 'customer':
      return syncCustomer(id, dependencies);
    case 'product':
      return syncProduct(id, dependencies);
    case 'product-type':
      return syncAttributes(id, dependencies);
    case 'channel':
      return syncInventorySource(id, dependencies);
    case 'inventory-entry':
      return syncInventoryEntry(id, dependencies);
    default:
      return 'skipped';
  }
}
