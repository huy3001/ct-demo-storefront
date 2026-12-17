import type { InventoryEntry } from '@commercetools/platform-sdk';
import type { InventorySourceItem } from '../generated/dabus-client';

type ExpandedInventoryEntry = InventoryEntry & {
  supplyChannel?: InventoryEntry['supplyChannel'] & {
    obj?: { key?: string };
  };
};

export function mapInventoryEntry(entry: InventoryEntry): InventorySourceItem {
  const expanded = entry as ExpandedInventoryEntry;
  const sourceCode =
    expanded.supplyChannel?.obj?.key ??
    (expanded.supplyChannel as { key?: string } | undefined)?.key;
  if (!sourceCode) {
    throw new Error(`Inventory Entry ${entry.id} has no supply channel key`);
  }
  return {
    sku: entry.sku,
    sourceCode,
    quantity: entry.quantityOnStock,
  };
}
