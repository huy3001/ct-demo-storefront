import { logger } from '../utils/logger.utils';
import type { OutboundDependencies } from './outbound-common';
import type { SyncOutcome } from './order-sync';
import type { SyncMessage } from './router';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNotFound(error: unknown): boolean {
  return isRecord(error) && (error.statusCode === 404 || error.status === 404);
}

async function productSkuForUnpublish(
  message: SyncMessage,
  { apiRoot }: OutboundDependencies
): Promise<string> {
  try {
    const { body: product } = await apiRoot
      .products()
      .withId({ ID: message.resource.id })
      .get()
      .execute();
    const currentOrStaged =
      product.masterData.current ?? product.masterData.staged;
    return (
      currentOrStaged.masterVariant.sku?.trim() ||
      message.resourceUserProvidedIdentifiers?.sku ||
      message.resourceUserProvidedIdentifiers?.key ||
      message.resource.id
    );
  } catch (error) {
    if (!isNotFound(error)) throw error;
    return (
      message.resourceUserProvidedIdentifiers?.sku ||
      message.resourceUserProvidedIdentifiers?.key ||
      message.resource.id
    );
  }
}

function parseInventoryEntryIdentifiers(
  message: SyncMessage
): { sourceCode: string; sku: string } | undefined {
  const entryKey = message.resourceUserProvidedIdentifiers?.key ?? '';
  const providedSku = message.resourceUserProvidedIdentifiers?.sku;
  if (providedSku && entryKey.startsWith(`${providedSku}-`)) {
    const sourceCode = entryKey.slice(providedSku.length + 1);
    return sourceCode ? { sourceCode, sku: providedSku } : undefined;
  }

  const separator = entryKey.lastIndexOf('-');
  if (separator <= 0 || separator === entryKey.length - 1) return undefined;
  return {
    sku: providedSku ?? entryKey.slice(0, separator),
    sourceCode: entryKey.slice(separator + 1),
  };
}

export async function syncDeletion(
  message: SyncMessage,
  dependencies: OutboundDependencies
): Promise<SyncOutcome> {
  const { typeId, id } = message.resource;
  const identifiers = message.resourceUserProvidedIdentifiers;

  if (
    typeId === 'product' &&
    (message.type === 'ProductUnpublished' ||
      message.type === 'ProductDeleted' ||
      message.notificationType === 'ResourceDeleted')
  ) {
    const sku =
      message.type === 'ProductUnpublished'
        ? await productSkuForUnpublish(message, dependencies)
        : identifiers?.sku || identifiers?.key || id;
    await dependencies.dabus.deleteProduct(sku);
    return 'deleted';
  }

  if (
    message.type === 'CustomerDeleted' ||
    message.notificationType === 'ResourceDeleted'
  ) {
    if (typeId === 'customer') {
      await dependencies.dabus.deleteCustomer(
        identifiers?.email || identifiers?.key || id
      );
      return 'deleted';
    }
  }

  if (message.notificationType !== 'ResourceDeleted') return 'skipped';

  switch (typeId) {
    case 'category':
      await dependencies.dabus.deleteCategory(
        identifiers?.key ||
          identifiers?.slug?.['en-US'] ||
          identifiers?.slug?.en ||
          id
      );
      return 'deleted';
    case 'channel':
      await dependencies.dabus.deleteInventorySource(identifiers?.key || id);
      return 'deleted';
    case 'inventory-entry': {
      const inventoryItem = parseInventoryEntryIdentifiers(message);
      if (!inventoryItem) {
        logger.warn(`Cannot resolve deleted inventory entry ${id} identifiers`);
        return 'skipped';
      }
      await dependencies.dabus.deleteInventoryItem(
        inventoryItem.sourceCode,
        inventoryItem.sku
      );
      return 'deleted';
    }
    case 'business-unit':
      await dependencies.dabus.deleteCompany(identifiers?.key || id);
      return 'deleted';
    default:
      return 'skipped';
  }
}
