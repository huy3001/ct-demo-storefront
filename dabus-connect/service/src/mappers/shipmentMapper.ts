import type {
  DeliveryItem,
  Order,
  OrderUpdateAction,
  ShipmentState,
} from '@commercetools/platform-sdk';

export interface DabusShipment {
  order_number: string;
  tracking_number: string;
  carrier?: string;
  status?: string;
  items?: Array<{ sku: string; qty: number }>;
}

export type ShipmentMappingResult =
  | { action: 'unchanged' }
  | { action: 'update'; actions: OrderUpdateAction[] };

export function sanitizeDeliveryKey(trackingNumber: string): string {
  const key = trackingNumber
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 256);
  if (!key) throw new Error('tracking_number cannot be converted to a valid Delivery key');
  return key;
}

function deliveredQuantities(order: Order): Map<string, number> {
  const delivered = new Map<string, number>();
  for (const delivery of order.shippingInfo?.deliveries ?? []) {
    for (const item of delivery.items) {
      delivered.set(item.id, (delivered.get(item.id) ?? 0) + item.quantity);
    }
  }
  return delivered;
}

function remainingItems(order: Order, delivered: Map<string, number>): DeliveryItem[] {
  return order.lineItems.flatMap((lineItem) => {
    const quantity = Math.max(0, lineItem.quantity - (delivered.get(lineItem.id) ?? 0));
    return quantity > 0 ? [{ id: lineItem.id, quantity }] : [];
  });
}

function matchedItems(
  order: Order,
  shipmentItems: DabusShipment['items']
): DeliveryItem[] {
  if (!shipmentItems?.length) {
    return remainingItems(order, deliveredQuantities(order));
  }

  const quantities = new Map<string, number>();
  for (const item of shipmentItems) {
    if (
      typeof item.sku !== 'string' ||
      !item.sku.trim() ||
      !Number.isSafeInteger(item.qty) ||
      item.qty <= 0
    ) {
      throw new Error('Shipment items require a non-empty sku and positive integer qty');
    }
    const exact = order.lineItems.find((lineItem) => lineItem.variant.sku === item.sku);
    const lineItem =
      exact ??
      order.lineItems.find(
        (candidate) =>
          candidate.variant.sku?.toLocaleLowerCase() === item.sku.toLocaleLowerCase()
      );
    if (!lineItem) throw new Error(`No Order line item matches SKU "${item.sku}"`);
    quantities.set(lineItem.id, (quantities.get(lineItem.id) ?? 0) + item.qty);
  }
  return [...quantities].map(([id, quantity]) => ({ id, quantity }));
}

function shipmentState(
  order: Order,
  newItems: DeliveryItem[]
): ShipmentState {
  const delivered = deliveredQuantities(order);
  for (const item of newItems) {
    delivered.set(item.id, (delivered.get(item.id) ?? 0) + item.quantity);
  }
  return order.lineItems.every(
    (lineItem) => (delivered.get(lineItem.id) ?? 0) >= lineItem.quantity
  )
    ? 'Shipped'
    : 'Partial';
}

export function mapDabusShipmentToOrderActions(
  order: Order,
  shipment: DabusShipment
): ShipmentMappingResult {
  const trackingNumber = shipment.tracking_number.trim();
  if (!trackingNumber) throw new Error('tracking_number is required');
  const key = sanitizeDeliveryKey(trackingNumber);
  const duplicate = (order.shippingInfo?.deliveries ?? []).some(
    (delivery) =>
      delivery.key === trackingNumber ||
      delivery.key === key ||
      delivery.parcels.some(
        (parcel) => parcel.trackingData?.trackingId === trackingNumber
      )
  );
  if (duplicate) return { action: 'unchanged' };

  const items = matchedItems(order, shipment.items);
  if (!items.length) throw new Error('Shipment has no unfulfilled line items');

  return {
    action: 'update',
    actions: [
      {
        action: 'addDelivery',
        deliveryKey: key,
        items,
        parcels: [
          {
            trackingData: {
              trackingId: trackingNumber,
              carrier: shipment.carrier?.trim() || 'Dabus',
              isReturn: false,
            },
          },
        ],
      },
      {
        action: 'changeShipmentState',
        shipmentState: shipmentState(order, items),
      },
      { action: 'setCustomField', name: 'lastUpdatedBy', value: 'dabus' },
      { action: 'setCustomField', name: 'dabusSyncStatus', value: 'SYNCED' },
    ],
  };
}
