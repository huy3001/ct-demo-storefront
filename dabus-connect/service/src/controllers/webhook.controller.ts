import { createHash, timingSafeEqual } from 'node:crypto';
import { Request, Response } from 'express';
import { createApiRoot } from '../clients/commercetools';
import CustomError from '../errors/custom.error';
import {
  detectInboundEntity,
  type InboundEntity,
  upsertInbound,
} from '../services/inbound-sync';
import { logger } from '../utils/logger.utils';

export const WEBHOOK_SECRET_HEADER = 'x-dabus-webhook-secret';

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

export function isAuthorized(header: unknown, secret: string): boolean {
  return (
    typeof header === 'string' &&
    timingSafeEqual(digest(header), digest(secret))
  );
}

const ENDPOINT_ENTITY: Record<string, InboundEntity> = {
  Order: 'order',
  Category: 'category',
  Company: 'company',
  Customer: 'customer',
  Product: 'product',
  Attribute: 'attribute',
  'Inventory Source': 'inventory-source',
  'Inventory Item': 'inventory-item',
  Shipment: 'shipment',
};

/** POST /service/webhooks/dabus */
export const post = async (request: Request, response: Response) => {
  const secret = process.env.DABUS_WEBHOOK_SECRET;
  if (!secret) {
    throw new CustomError(500, 'DABUS_WEBHOOK_SECRET is not configured');
  }
  if (!isAuthorized(request.header(WEBHOOK_SECRET_HEADER), secret)) {
    throw new CustomError(401, 'Unauthorized');
  }

  const result = await upsertInbound(createApiRoot(), request.body);
  logger.info(`Dabus webhook ${result.entity}: ${result.outcome}`);
  response.status(204).send();
};

/** POST /service/api/dabus/simulate-webhook */
export const simulate = async (request: Request, response: Response) => {
  const raw = request.body;
  if (
    typeof raw !== 'object' ||
    raw === null ||
    Array.isArray(raw)
  ) {
    throw new CustomError(400, 'Webhook body must be an object');
  }

  if ('endpoint' in raw) {
    const endpoint = typeof raw.endpoint === 'string' ? raw.endpoint : '';
    const entity = ENDPOINT_ENTITY[endpoint];
    const body = raw.body;
    if (
      !entity ||
      typeof body !== 'object' ||
      body === null ||
      Array.isArray(body)
    ) {
      throw new CustomError(400, 'Invalid simulation request');
    }
    const identifier =
      typeof raw.identifier === 'string' ? raw.identifier.trim() : '';
    const payload = { ...body } as Record<string, unknown>;
    if (entity === 'inventory-item' && !payload.source_code && identifier) {
      payload.source_code = identifier;
    }
    if (entity === 'shipment' && !payload.tracking_number && identifier) {
      payload.tracking_number = identifier;
    }
    try {
      const result = await upsertInbound(createApiRoot(), payload, entity);
      if (entity === 'shipment') {
        const trackingNumber =
          typeof payload.tracking_number === 'string'
            ? payload.tracking_number
            : identifier;
        const isCreate = raw.command === 'Create Shipment';
        response.status(200).json({
          status: 200,
          endpoint,
          command: raw.command,
          identifier: trackingNumber,
          outcome: isCreate ? 'created' : 'updated',
          message: isCreate
            ? 'Delivery and Parcel added to Order in commercetools'
            : `Shipment ${result.outcome} in commercetools`,
          updatedEntity: result.resource,
        });
        return;
      }
      response.status(200).json({
        status: 200,
        endpoint,
        command: raw.command,
        identifier:
          identifier ||
          payload.order_number ||
          payload.code ||
          payload.email ||
          payload.sku ||
          payload.tracking_number ||
          null,
        outcome: result.outcome,
        message: `${endpoint} ${result.outcome} in commercetools`,
        updatedEntity: result.resource,
      });
    } catch (error) {
      const status =
        error instanceof CustomError ? Number(error.statusCode) : 502;
      response.status(status).json({
        status,
        endpoint,
        command: raw.command,
        identifier,
        outcome: 'failed',
        message: error instanceof Error ? error.message : 'Simulation failed',
        updatedEntity: null,
      });
    }
    return;
  }

  try {
    const entity = detectInboundEntity(raw);
    const result = await upsertInbound(createApiRoot(), raw, entity);
    response.status(200).json({
      status: 200,
      entity,
      outcome: result.outcome,
      updatedEntity: result.resource,
    });
  } catch (error) {
    throw error instanceof CustomError
      ? error
      : new CustomError(502, 'Unable to complete the simulation');
  }
};
