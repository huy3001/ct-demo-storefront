import type {
  Delivery,
  Order,
  Parcel,
} from '@commercetools/platform-sdk';
import { mapOrderDeliveryToShipment } from '../mappers/shipmentMapper';
import { logger } from '../utils/logger.utils';
import type { OutboundDependencies } from './outbound-common';
import {
  LAST_UPDATED_BY,
  type SyncOutcome,
  writeOrderCustomFields,
} from './order-sync';

export interface ShipmentMessage {
  type: 'DeliveryAdded' | 'ParcelAddedToDelivery';
  orderId: string;
  delivery?: Delivery;
  parcel?: Parcel;
}

function selectDelivery(
  order: Order,
  message: ShipmentMessage
): Delivery | undefined {
  const deliveries = order.shippingInfo?.deliveries ?? [];
  if (message.delivery) {
    const current = deliveries.find(
      (delivery) => delivery.id === message.delivery?.id
    );
    if (current) return current;
    if (message.type === 'ParcelAddedToDelivery' && message.parcel) {
      return {
        ...message.delivery,
        parcels: [
          ...message.delivery.parcels.filter(
            (parcel) => parcel.id !== message.parcel?.id
          ),
          message.parcel,
        ],
      };
    }
    return message.delivery;
  }
  return deliveries[deliveries.length - 1];
}

function sanitizeDeliveryKey(trackingNumber: string): string {
  return trackingNumber
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 256);
}

function isInboundDabusDelivery(delivery: Delivery): boolean {
  if (delivery.custom?.fields?.lastUpdatedBy === 'dabus') return true;
  if (!delivery.key) return false;

  return delivery.parcels.some((parcel) => {
    const trackingId = parcel.trackingData?.trackingId?.trim();
    return (
      trackingId !== undefined &&
      (delivery.key === trackingId ||
        delivery.key === sanitizeDeliveryKey(trackingId))
    );
  });
}

export async function syncShipment(
  message: ShipmentMessage,
  { apiRoot, dabus }: OutboundDependencies
): Promise<SyncOutcome> {
  const order = (
    await apiRoot.orders().withId({ ID: message.orderId }).get().execute()
  ).body;
  const delivery = selectDelivery(order, message);
  if (!delivery) {
    logger.info(`Skipping shipment for order ${order.id}: delivery is unavailable`);
    return 'skipped';
  }
  if (isInboundDabusDelivery(delivery)) {
    logger.info(`Skipping shipment for order ${order.id}: delivery is Dabus-originated`);
    return 'skipped';
  }

  const parcel =
    (message.parcel &&
      (delivery.parcels.find((candidate) => candidate.id === message.parcel?.id) ??
        message.parcel)) ||
    undefined;
  const shipment = mapOrderDeliveryToShipment(order, delivery, parcel);
  await dabus.upsertShipment(shipment);
  await writeOrderCustomFields(apiRoot, order.id, {
    [LAST_UPDATED_BY]: 'commercetools',
  });
  return 'synced';
}
