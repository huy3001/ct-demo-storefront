import { Request, Response } from 'express';
import { createApiRoot } from '../clients/commercetools';
import { getDabusClient } from '../clients/dabus';
import CustomError from '../errors/custom.error';
import { parseSyncMessage, routeSync } from '../sync/router';
import { logger } from '../utils/logger.utils';

/**
 * Receives AWS SNS or Google Cloud Pub/Sub push messages carrying an Order
 * message. Valid and intentionally skipped messages are acknowledged; only
 * transient failures answer 500 so the delivery service redelivers.
 */
export const post = async (request: Request, response: Response) => {
  if (
    request.body?.Type === 'SubscriptionConfirmation' &&
    typeof request.body?.SubscribeURL === 'string'
  ) {
    logger.info('Confirming AWS SNS subscription');
    try {
      const confirmation = await fetch(request.body.SubscribeURL, {
        method: 'GET',
        signal: AbortSignal.timeout(10_000),
        redirect: 'error',
      });
      if (!confirmation.ok) {
        throw new Error(
          `AWS SNS confirmation endpoint returned ${confirmation.status}`
        );
      }
    } catch (error) {
      logger.error(`AWS SNS subscription confirmation failed: ${String(error)}`);
      throw new CustomError(
        500,
        'AWS SNS subscription confirmation failed; notification will be retried'
      );
    }
    response.status(200).send();
    return;
  }

  let data: unknown;
  if (typeof request.body?.Message === 'string') {
    try {
      data = JSON.parse(request.body.Message);
    } catch {
      throw new CustomError(400, 'Bad request: SNS Message is not valid JSON');
    }
  } else if (typeof request.body?.message?.data === 'string') {
    try {
      data = JSON.parse(
        Buffer.from(request.body.message.data, 'base64').toString('utf-8')
      );
    } catch {
      throw new CustomError(400, 'Bad request: Pub/Sub data is not valid JSON');
    }
  } else {
    logger.error('Missing or unsupported SNS/Pub/Sub message envelope');
    throw new CustomError(
      400,
      'Bad request: Unsupported SNS or Pub/Sub message format'
    );
  }

  const notificationType =
    typeof data === 'object' &&
    data !== null &&
    'notificationType' in data &&
    typeof data.notificationType === 'string'
      ? data.notificationType
      : 'unknown';
  const resourceTypeId =
    typeof data === 'object' &&
    data !== null &&
    'resource' in data &&
    typeof data.resource === 'object' &&
    data.resource !== null &&
    'typeId' in data.resource &&
    typeof data.resource.typeId === 'string'
      ? data.resource.typeId
      : 'unknown';
  logger.info(
    `Incoming commercetools notification: notificationType=${notificationType} resource.typeId=${resourceTypeId}`
  );

  const message = parseSyncMessage(data);
  if (!message) {
    // Includes the ResourceCreated notification sent when the subscription is created.
    logger.info('Ignoring unsupported subscription notification');
    response.status(204).send();
    return;
  }

  const orderOrigin = process.env.DABUS_ORDER_ORIGIN;
  if (
    message.resource.typeId === 'order' &&
    (message.type === 'OrderCreated' ||
      message.type === 'OrderStateChanged') &&
    !orderOrigin
  ) {
    throw new CustomError(500, 'DABUS_ORDER_ORIGIN is not configured');
  }

  try {
    const outcome = await routeSync(message, {
      apiRoot: createApiRoot(),
      dabus: getDabusClient(),
    }, orderOrigin ?? '');
    logger.info(
      `${message.resource.typeId} ${message.resource.id} sync outcome: ${outcome}`
    );
  } catch (error) {
    logger.error(
      `${message.resource.typeId} ${message.resource.id} sync failed: ${String(error)}`
    );
    throw new CustomError(500, 'Sync failed; message will be retried');
  }

  response.status(204).send();
};
