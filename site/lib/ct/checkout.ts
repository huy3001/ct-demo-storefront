import { randomUUID } from 'crypto';
import { ctEnv, ctRegion } from './env';
import { fetchClientCredentialsToken } from './auth';

export interface CheckoutSessionResult {
  sessionId: string;
  projectKey: string;
  region: string;
  orderNumber: string;
}

function orderNumberPart(value: string | undefined, fallback: string): string {
  const normalized = value
    ?.normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return normalized || fallback;
}

export function createFutureOrderNumber(user?: string): string {
  const userPart = orderNumberPart(user, 'user');
  return `${userPart}-order-${randomUUID().replaceAll('-', '')}`;
}

/**
 * Creates a commercetools Checkout Session for the given cart via the Sessions API.
 * Uses a project-wide client-credentials token scoped with `manage_sessions`.
 */
export async function createCheckoutSession(
  cartId: string,
  orderNumber: string,
): Promise<CheckoutSessionResult> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(orderNumber)) {
    throw new Error('Order number must contain only lowercase letters, numbers, and hyphens');
  }

  const projectKey = ctEnv.projectKey();
  const region = ctRegion();
  const { accessToken } = await fetchClientCredentialsToken();
  const authHeader = ['Bearer', accessToken].join(' ');

  const res = await fetch(`https://session.${region}.commercetools.com/${projectKey}/sessions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: authHeader,
    },
    body: JSON.stringify({
      cart: { cartRef: { id: cartId } },
      metadata: {
        applicationKey: ctEnv.checkoutAppKey(),
        futureOrderNumber: orderNumber,
      },
    }),
    cache: 'no-store',
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Failed to create Checkout session (${res.status}): ${text}`);
  }

  const data = (await res.json()) as { id: string };
  return { sessionId: data.id, projectKey, region, orderNumber };
}
