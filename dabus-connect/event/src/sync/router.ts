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
import { syncShipment } from './shipment-sync';
import type { Delivery, Parcel } from '@commercetools/platform-sdk';
import { syncDeletion } from './deletion-sync';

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
const MESSAGE_TYPES = new Set([
  'order',
  'business-unit',
  'customer',
  'product',
  'inventory-entry',
]);
const CHANGE_TYPES = new Set([
  'category',
  'channel',
  'product-type',
  'inventory-entry',
  'business-unit',
  'customer',
]);

export interface ResourceUserProvidedIdentifiers {
  key?: string;
  slug?: Record<string, string>;
  sku?: string;
  orderNumber?: string;
  email?: string;
}

export interface SyncMessage {
  resource: { typeId: string; id: string };
  type?: string;
  notificationType:
    | 'Message'
    | 'ResourceCreated'
    | 'ResourceUpdated'
    | 'ResourceDeleted';
  resourceUserProvidedIdentifiers?: ResourceUserProvidedIdentifiers;
  delivery?: Delivery;
  parcel?: Parcel;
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
    notificationType === 'ResourceUpdated' ||
    notificationType === 'ResourceDeleted';
  const isMessage = notificationType === 'Message' && MESSAGE_TYPES.has(typeId);
  if (!(isMessage || (isChangeNotification && CHANGE_TYPES.has(typeId)))) {
    return undefined;
  }
  return {
    resource: { typeId, id },
    notificationType,
    ...(isRecord(data.resourceUserProvidedIdentifiers) ||
    typeof data.email === 'string'
      ? {
          resourceUserProvidedIdentifiers: {
            ...(isRecord(data.resourceUserProvidedIdentifiers)
              ? parseIdentifiers(data.resourceUserProvidedIdentifiers)
              : {}),
            ...(typeof data.email === 'string' ? { email: data.email } : {}),
          },
        }
      : {}),
    ...(typeof data.type === 'string' ? { type: data.type } : {}),
    ...(isRecord(data.delivery)
      ? { delivery: data.delivery as unknown as Delivery }
      : {}),
    ...(isRecord(data.parcel)
      ? { parcel: data.parcel as unknown as Parcel }
      : {}),
  };
}

function parseIdentifiers(
  value: Record<string, unknown>
): ResourceUserProvidedIdentifiers {
  const slug = isRecord(value.slug)
    ? Object.fromEntries(
        Object.entries(value.slug).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string'
        )
      )
    : undefined;
  return {
    ...(typeof value.key === 'string' ? { key: value.key } : {}),
    ...(slug ? { slug } : {}),
    ...(typeof value.sku === 'string' ? { sku: value.sku } : {}),
    ...(typeof value.orderNumber === 'string'
      ? { orderNumber: value.orderNumber }
      : {}),
    ...(typeof value.email === 'string' ? { email: value.email } : {}),
  };
}

export async function routeSync(
  message: SyncMessage,
  dependencies: OutboundDependencies,
  orderOrigin: string
): Promise<SyncOutcome> {
  const { typeId, id } = message.resource;
  if (
    message.notificationType === 'ResourceDeleted' ||
    message.type === 'ProductDeleted' ||
    message.type === 'ProductUnpublished' ||
    message.type === 'CustomerDeleted'
  ) {
    return syncDeletion(message, dependencies);
  }
  switch (typeId) {
    case 'order':
      if (
        message.type === 'DeliveryAdded' ||
        message.type === 'ParcelAddedToDelivery'
      ) {
        return syncShipment(
          {
            type: message.type,
            orderId: id,
            delivery: message.delivery,
            parcel: message.parcel,
          },
          dependencies
        );
      }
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
