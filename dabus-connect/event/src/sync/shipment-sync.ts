import type {
  Delivery,
  Order,
  Parcel,
} from '@commercetools/platform-sdk';
import { mapOrderDeliveryToShipment } from '../mappers/shipmentMapper';
import { logger } from '../utils/logger.utils';
import type { OutboundDependencies } from './outbound-common';
import type { SyncOutcome } from './order-sync';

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

export async function syncShipment(
  message: ShipmentMessage,
  { apiRoot, dabus }: OutboundDependencies
): Promise<SyncOutcome> {
  const order = (
    await apiRoot.orders().withId({ ID: message.orderId }).get().execute()
  ).body;
  if (order.custom?.fields?.lastUpdatedBy === 'dabus') {
    logger.info(`Skipping shipment for order ${order.id}: lastUpdatedBy is dabus`);
    return 'skipped';
  }

  const delivery = selectDelivery(order, message);
  if (!delivery) {
    logger.info(`Skipping shipment for order ${order.id}: delivery is unavailable`);
    return 'skipped';
  }
  const shipment = mapOrderDeliveryToShipment(order, delivery);
  if (!shipment) {
    logger.info(`Skipping shipment for order ${order.id}: tracking data is unavailable`);
    return 'skipped';
  }

  await dabus.upsertShipment(shipment);
  return 'synced';
}
