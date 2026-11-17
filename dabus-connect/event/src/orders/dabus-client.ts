import { Order as DabusOrder } from '../generated/dabus-client';

export interface DabusConfig {
  apiUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
}

function httpsUrl(value: string | undefined, name: string): string {
  if (!value) throw new Error(`Missing ${name}`);
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      `${name} must be an HTTPS URL without credentials, query, or fragment`
    );
  }
  return url.toString().replace(/\/$/, '');
}

export function readDabusConfig(): DabusConfig {
  const clientId = process.env.DABUS_CLIENT_ID;
  const clientSecret = process.env.DABUS_CLIENT_SECRET;
  if (!clientId || !clientSecret)
    throw new Error('Missing DaBus client credentials');
  return {
    apiUrl: httpsUrl(process.env.DABUS_API_URL, 'DABUS_API_URL'),
    tokenUrl: httpsUrl(process.env.DABUS_TOKEN_URL, 'DABUS_TOKEN_URL'),
    clientId,
    clientSecret,
  };
}

function isTokenResponse(value: unknown): value is { access_token: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'access_token' in value &&
    typeof value.access_token === 'string' &&
    value.access_token.length > 0
  );
}

export class DabusClient {
  constructor(private readonly config: DabusConfig) {}

  private async request(
    url: string,
    init: NonNullable<Parameters<typeof fetch>[1]>
  ): Promise<Response> {
    return fetch(url, {
      ...init,
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
  }

  async createOrder(order: DabusOrder): Promise<void> {
    const tokenResponse = await this.request(this.config.tokenUrl, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    if (!tokenResponse.ok)
      throw new Error(`DaBus token request failed: ${tokenResponse.status}`);
    const token: unknown = await tokenResponse.json();
    if (!isTokenResponse(token))
      throw new Error('DaBus token response is invalid');

    const headers = { authorization: `Bearer ${token.access_token}` };
    const orderUrl = `${this.config.apiUrl}/order/${encodeURIComponent(order.order_number)}`;
    const existing = await this.request(orderUrl, { method: 'GET', headers });
    if (existing.ok) return;
    if (existing.status !== 404)
      throw new Error(`DaBus order lookup failed: ${existing.status}`);

    const created = await this.request(`${this.config.apiUrl}/order`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(order),
    });
    if (created.ok) return;
    if (created.status === 400 || created.status === 409) {
      const duplicate = await this.request(orderUrl, {
        method: 'GET',
        headers,
      });
      if (duplicate.ok) return;
      if (duplicate.status !== 404)
        throw new Error(`DaBus order lookup failed: ${duplicate.status}`);
    }
    throw new Error(`DaBus order creation failed: ${created.status}`);
  }
}
