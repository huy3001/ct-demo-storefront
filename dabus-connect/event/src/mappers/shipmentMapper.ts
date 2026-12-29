import type { Delivery, Order } from '@commercetools/platform-sdk';

export interface DabusShipment {
  order_number: string;
  tracking_number: string;
  carrier: string;
  status: string;
  items: Array<{ sku: string; qty: number }>;
}

export function mapOrderDeliveryToShipment(
  order: Order,
  delivery: Delivery,
  parcel = delivery.parcels[delivery.parcels.length - 1]
): DabusShipment {
  const trackingNumber =
    parcel?.trackingData?.trackingId?.trim() ||
    delivery.key?.trim() ||
    delivery.id;
  const carrier = parcel?.trackingData?.carrier?.trim() || 'Standard';

  const items = delivery.items.map((deliveryItem) => {
    const lineItem = order.lineItems.find(
      (candidate) => candidate.id === deliveryItem.id
    );
    const sku = lineItem?.variant.sku?.trim();
    if (!sku) {
      throw new Error(
        `Delivery item "${deliveryItem.id}" has no matching Order line item SKU`
      );
    }
    return { sku, qty: deliveryItem.quantity };
  });

  return {
    order_number: order.orderNumber ?? order.id,
    tracking_number: trackingNumber,
    carrier,
    status: 'shipped',
    items,
  };
}
