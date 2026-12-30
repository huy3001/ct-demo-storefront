import { randomBytes } from 'node:crypto';
import type {
  AssociateDraft,
  BusinessUnitStatus,
  BusinessUnitUpdateAction,
  CategoryUpdateAction,
  ChannelUpdateAction,
  CustomerUpdateAction,
  FieldDefinition,
  InventoryEntryUpdateAction,
  OrderUpdateAction,
  Product,
  ProductTypeUpdateAction,
  ProductUpdateAction,
} from '@commercetools/platform-sdk';
import type { ByProjectKeyRequestBuilder } from '@commercetools/platform-sdk/dist/declarations/src/generated/client/by-project-key-request-builder';
import CustomError from '../errors/custom.error';
import { mapDabusCategoryToCtDraft } from '../mappers/category.mapper';
import {
  mapDabusAttributeToCtDraft,
  mapDabusInventoryItemToCtDraft,
  mapDabusInventorySourceToCtDraft,
} from '../mappers/catalog-inventory.mapper';
import {
  mapDabusCompanyToCtDraft,
  mapDabusCustomerToCtDraft,
  mapDabusOrderToCtDraft,
  mapDabusProductToCtDraft,
} from '../mappers/creation.mapper';
import {
  mapDabusShipmentToOrderActions,
  type DabusShipment,
} from '../mappers/shipmentMapper';
import { logger } from '../utils/logger.utils';

export const CUSTOM_TYPE_KEY = 'dabus-sync-metadata';
const FIELDS = {
  lastUpdatedBy: 'dabus',
  dabusSyncStatus: 'SYNCED',
} as const;

export type InboundEntity =
  | 'order'
  | 'category'
  | 'company'
  | 'customer'
  | 'product'
  | 'attribute'
  | 'inventory-source'
  | 'inventory-item'
  | 'shipment';

type Input = Record<string, unknown>;
type Custom = { type: { id: string }; fields?: Record<string, unknown> };
type MetadataAction =
  | {
      action: 'setCustomField';
      name: 'lastUpdatedBy' | 'dabusSyncStatus';
      value: string;
    }
  | {
      action: 'setCustomType';
      type: { typeId: 'type'; key: typeof CUSTOM_TYPE_KEY };
      fields: typeof FIELDS;
    };

export interface InboundResult {
  entity: InboundEntity;
  outcome: 'created' | 'updated' | 'unchanged';
  resource: unknown;
}

const fieldDefinitions: FieldDefinition[] = [
  {
    name: 'lastUpdatedBy',
    label: { en: 'Last updated by' },
    required: false,
    type: { name: 'String' },
  },
  {
    name: 'dabusSyncStatus',
    label: { en: 'Dabus sync status' },
    required: false,
    type: { name: 'String' },
  },
];

function isRecord(value: unknown): value is Input {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function statusCode(error: unknown): number | undefined {
  return isRecord(error) && typeof error.statusCode === 'number'
    ? error.statusCode
    : undefined;
}

const escapedPredicateValue = (value: string) => value.replace(/"/g, '\\"');
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type CustomerEmailLookup = {
  withEmail: (args: { email: string }) => {
    get: () => {
      execute: () => Promise<{ body: { id: string } }>;
    };
  };
};

function supportsCustomerEmailLookup(
  value: unknown
): value is CustomerEmailLookup {
  return isRecord(value) && typeof value.withEmail === 'function';
}

async function resolveCustomerIdByEmail(
  apiRoot: ByProjectKeyRequestBuilder,
  email: string
): Promise<string | undefined> {
  const customers = apiRoot.customers();
  const customer = await getOptional(async () => {
    if (supportsCustomerEmailLookup(customers)) {
      return customers.withEmail({ email }).get().execute();
    }
    const response = await customers
      .get({
        queryArgs: {
          where: `email = "${escapedPredicateValue(email)}"`,
          limit: 1,
        },
      })
      .execute();
    const match = response.body.results[0];
    if (!match) return Promise.reject({ statusCode: 404 });
    return { body: match };
  });
  return customer?.id;
}

function parseCompanyStatus(body: Input): BusinessUnitStatus | undefined {
  return body.status === 'Active' || body.status === 'Inactive'
    ? body.status
    : undefined;
}

async function resolveCompanyAssociates(
  apiRoot: ByProjectKeyRequestBuilder,
  body: Input
): Promise<AssociateDraft[] | undefined> {
  if (!('associates' in body)) return undefined;
  if (!Array.isArray(body.associates)) {
    throw new CustomError(400, 'associates must be an array');
  }

  const associates: AssociateDraft[] = [];
  for (const value of body.associates) {
    if (!isRecord(value)) {
      throw new CustomError(400, 'Each associate must be an object');
    }
    if (
      !Array.isArray(value.roles) ||
      value.roles.some((role) => typeof role !== 'string')
    ) {
      throw new CustomError(400, 'Each associate roles field must be an array of strings');
    }

    const customerId =
      typeof value.customer_id === 'string' &&
      UUID_PATTERN.test(value.customer_id.trim())
        ? value.customer_id.trim()
        : undefined;
    const email =
      typeof value.email === 'string' ? value.email.trim() : undefined;
    const resolvedCustomerId =
      customerId ||
      (email ? await resolveCustomerIdByEmail(apiRoot, email) : undefined);

    if (!resolvedCustomerId) {
      logger.warn(
        `Skipping Dabus Company associate${email ? ` "${email}"` : ''}: Customer not found in commercetools`
      );
      continue;
    }

    associates.push({
      customer: { typeId: 'customer', id: resolvedCustomerId },
      associateRoleAssignments: value.roles.map((role) => ({
        associateRole: {
          typeId: 'associate-role',
          key: role.trim(),
        },
        inheritance: 'Enabled',
      })),
    });
  }
  return associates;
}

async function getOptional<T>(read: () => Promise<{ body: T }>): Promise<T | undefined> {
  try {
    return (await read()).body;
  } catch (error) {
    if (statusCode(error) === 404) return undefined;
    throw error;
  }
}

export function detectInboundEntity(body: unknown): InboundEntity {
  if (!isRecord(body)) throw new CustomError(400, 'Webhook body must be an object');
  const explicit = body.entity ?? body.type;
  if (typeof explicit === 'string') {
    const normalized = explicit.toLowerCase().replace(/_/g, '-');
    const aliases: Record<string, InboundEntity> = {
      order: 'order',
      category: 'category',
      company: 'company',
      'business-unit': 'company',
      customer: 'customer',
      product: 'product',
      attribute: 'attribute',
      'inventory-source': 'inventory-source',
      'inventory-item': 'inventory-item',
      'inventory-entry': 'inventory-item',
      shipment: 'shipment',
    };
    if (aliases[normalized]) return aliases[normalized];
    if (body.entity !== undefined) {
      throw new CustomError(400, `Unsupported webhook entity "${explicit}"`);
    }
  }
  if (
    typeof body.order_number === 'string' &&
    typeof body.tracking_number === 'string'
  ) {
    return 'shipment';
  }
  if (typeof body.order_number === 'string') return 'order';
  if (
    typeof body.email === 'string' &&
    (typeof body.first_name === 'string' || typeof body.last_name === 'string')
  )
    return 'customer';
  if (typeof body.sku === 'string' && 'quantity' in body) return 'inventory-item';
  if (typeof body.sku === 'string' && 'price' in body) return 'product';
  if ('contact_name' in body || 'country_id' in body) return 'inventory-source';
  if (typeof body.code === 'string' && 'type' in body) return 'attribute';
  if (
    'parent_code' in body ||
    'position' in body ||
    typeof body.code === 'string'
  )
    return 'category';
  if (
    typeof body.name === 'string' &&
    typeof body.email === 'string' &&
    typeof body.identifier === 'string'
  )
    return 'company';
  throw new CustomError(400, 'Unable to detect webhook entity');
}

async function ensureMetadataFields(
  apiRoot: ByProjectKeyRequestBuilder,
  typeId: string
): Promise<void> {
  const { body: type } = await apiRoot.types().withId({ ID: typeId }).get().execute();
  const present = new Set(type.fieldDefinitions.map((field) => field.name));
  const missing = fieldDefinitions.filter((field) => !present.has(field.name));
  if (missing.length === 0) return;
  await apiRoot
    .types()
    .withId({ ID: typeId })
    .post({
      body: {
        version: type.version,
        actions: missing.map((fieldDefinition) => ({
          action: 'addFieldDefinition',
          fieldDefinition,
        })),
      },
    })
    .execute();
}

async function metadataActions(
  apiRoot: ByProjectKeyRequestBuilder,
  custom: Custom | undefined
): Promise<MetadataAction[]> {
  if (!custom) {
    return [
      {
        action: 'setCustomType',
        type: { typeId: 'type', key: CUSTOM_TYPE_KEY },
        fields: FIELDS,
      },
    ];
  }
  await ensureMetadataFields(apiRoot, custom.type.id);
  return [
    { action: 'setCustomField', name: 'lastUpdatedBy', value: 'dabus' },
    { action: 'setCustomField', name: 'dabusSyncStatus', value: 'SYNCED' },
  ];
}

async function retryUpdate<T>(
  read: () => Promise<T>,
  update: (resource: T) => Promise<T>
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const current = await read();
    try {
      return await update(current);
    } catch (error) {
      if (statusCode(error) !== 409 || attempt >= 3) throw error;
    }
  }
}

async function upsertCategory(apiRoot: ByProjectKeyRequestBuilder, body: Input) {
  const draft = mapDabusCategoryToCtDraft(body);
  const code = String(draft.key);
  const current = await getOptional(() =>
    apiRoot.categories().withKey({ key: code }).get().execute()
  );
  if (!current) {
    const resource = (
      await apiRoot.categories().post({
        body: {
          ...draft,
          custom: { type: { typeId: 'type', key: CUSTOM_TYPE_KEY }, fields: FIELDS },
        },
      }).execute()
    ).body;
    return { outcome: 'created' as const, resource };
  }
  const actions: CategoryUpdateAction[] = [
    { action: 'changeName', name: draft.name },
    ...(draft.parent ? [{ action: 'changeParent' as const, parent: draft.parent }] : []),
    ...(draft.orderHint ? [{ action: 'changeOrderHint' as const, orderHint: draft.orderHint }] : []),
    ...(await metadataActions(apiRoot, current.custom as Custom | undefined)),
  ];
  const resource = await retryUpdate(
    () => apiRoot.categories().withKey({ key: code }).get().execute().then((r) => r.body),
    (latest) => apiRoot.categories().withKey({ key: code }).post({
      body: { version: latest.version, actions },
    }).execute().then((r) => r.body)
  );
  return { outcome: 'updated' as const, resource };
}

async function upsertCompany(apiRoot: ByProjectKeyRequestBuilder, body: Input) {
  const draft = mapDabusCompanyToCtDraft(body);
  const associates = await resolveCompanyAssociates(apiRoot, body);
  const status = parseCompanyStatus(body);
  const current = await getOptional(() =>
    apiRoot.businessUnits().withKey({ key: draft.key }).get().execute()
  );
  if (!current) {
    const resource = (
      await apiRoot.businessUnits().post({
        body: {
          ...draft,
          ...(associates ? { associates } : {}),
          ...(status ? { status } : {}),
          custom: { type: { typeId: 'type', key: CUSTOM_TYPE_KEY }, fields: FIELDS },
        },
      }).execute()
    ).body;
    return { outcome: 'created' as const, resource };
  }
  const resource = await retryUpdate(
    () => apiRoot.businessUnits().withKey({ key: draft.key }).get().execute().then((r) => r.body),
    async (latest) => {
      const actions: BusinessUnitUpdateAction[] = [
        { action: 'changeName', name: draft.name },
        { action: 'setContactEmail', contactEmail: draft.contactEmail },
        ...(associates ? [{ action: 'setAssociates' as const, associates }] : []),
        ...(status ? [{ action: 'changeStatus' as const, status }] : []),
        ...(await metadataActions(apiRoot, latest.custom as Custom | undefined)),
      ];
      return apiRoot.businessUnits().withKey({ key: draft.key }).post({
        body: { version: latest.version, actions },
      }).execute().then((r) => r.body);
    }
  );
  return { outcome: 'updated' as const, resource };
}

async function upsertCustomer(apiRoot: ByProjectKeyRequestBuilder, body: Input) {
  const email = String(body.email ?? '');
  const current = await getOptional(() =>
    apiRoot.customers().get({ queryArgs: { where: `email = "${escapedPredicateValue(email)}"`, limit: 1 } })
      .execute().then((response) => ({ body: response.body.results[0] }))
  );
  if (!current) {
    const draft = mapDabusCustomerToCtDraft(
      body,
      randomBytes(32).toString('base64url')
    );
    const resource = (
      await apiRoot.customers().post({
        body: {
          ...draft,
          custom: { type: { typeId: 'type', key: CUSTOM_TYPE_KEY }, fields: FIELDS },
        },
      }).execute()
    ).body.customer;
    return { outcome: 'created' as const, resource };
  }
  const draft = mapDabusCustomerToCtDraft(body, '');
  const resource = await retryUpdate(
    () => apiRoot.customers().withId({ ID: current.id }).get().execute().then((r) => r.body),
    async (latest) => {
      const actions: CustomerUpdateAction[] = [
        { action: 'changeEmail', email: draft.email },
        { action: 'setFirstName', firstName: draft.firstName },
        { action: 'setLastName', lastName: draft.lastName },
        ...(await metadataActions(apiRoot, latest.custom as Custom | undefined)),
      ];
      return apiRoot.customers().withId({ ID: latest.id }).post({
        body: { version: latest.version, actions },
      }).execute().then((r) => r.body);
    }
  );
  return { outcome: 'updated' as const, resource };
}

async function resolveProductType(apiRoot: ByProjectKeyRequestBuilder, body: Input) {
  if (typeof body.product_type_key === 'string' && body.product_type_key.trim()) {
    return apiRoot.productTypes().withKey({ key: body.product_type_key.trim() }).get().execute().then((r) => r.body);
  }
  const key = process.env.CTP_DEFAULT_PRODUCT_TYPE_KEY || 'generic-product';
  const configuredProductType = await getOptional(() =>
    apiRoot.productTypes().withKey({ key }).get().execute()
  );
  if (configuredProductType) return configuredProductType;

  const result = await apiRoot
    .productTypes()
    .get({ queryArgs: { limit: 10 } })
    .execute();
  const productType =
    result.body.results.find((candidate) =>
      (candidate.attributes ?? []).every((attribute) => !attribute.isRequired)
    ) ?? result.body.results[0];
  if (!productType) throw new CustomError(400, 'No Product Type exists in the project');
  return productType;
}

async function upsertProduct(apiRoot: ByProjectKeyRequestBuilder, body: Input) {
  const sku = String(body.sku ?? '');
  const existing = await apiRoot.products().get({
    queryArgs: { where: `masterData(current(masterVariant(sku = "${escapedPredicateValue(sku)}")))`, limit: 1 },
  }).execute();
  const current = existing.body.results[0];
  if (!current) {
    const productType = await resolveProductType(apiRoot, body);
    const draft = mapDabusProductToCtDraft(
      body,
      { typeId: 'product-type', id: productType.id },
      Date.now()
    );
    const resource = (await apiRoot.products().post({ body: draft }).execute()).body;
    return { outcome: 'created' as const, resource };
  }
  const productType = await resolveProductType(apiRoot, body);
  const draft = mapDabusProductToCtDraft(
    body,
    { typeId: 'product-type', id: productType.id },
    Date.now()
  );
  const price = draft.masterVariant?.prices?.[0];
  if (!price) throw new CustomError(400, 'Product price is required');
  const resource = await retryUpdate(
    () => apiRoot.products().withId({ ID: current.id }).get().execute().then((r) => r.body),
    (latest) => {
      const variant = latest.masterData.staged.masterVariant;
      const existingPrice = variant.prices?.[0];
      const actions: ProductUpdateAction[] = [
        { action: 'changeName', name: draft.name, staged: true },
        existingPrice
          ? { action: 'changePrice', priceId: existingPrice.id, price: price, staged: true }
          : { action: 'addPrice', variantId: variant.id, price, staged: true },
        { action: 'publish' },
      ];
      return apiRoot.products().withId({ ID: latest.id }).post({
        body: { version: latest.version, actions },
      }).execute().then((r) => r.body);
    }
  );
  return { outcome: 'updated' as const, resource };
}

async function upsertAttribute(apiRoot: ByProjectKeyRequestBuilder, body: Input) {
  const draft = mapDabusAttributeToCtDraft(body);
  const productType = await resolveProductType(apiRoot, body);
  const outcome = productType.attributes?.some(
    (attribute) => attribute.name === draft.name
  )
    ? 'updated' as const
    : 'created' as const;
  const resource = await retryUpdate(
    () => apiRoot.productTypes().withId({ ID: productType.id }).get().execute().then((r) => r.body),
    (latest) => {
      const existing = latest.attributes?.find(
        (attribute) => attribute.name === draft.name
      );
      const actions: ProductTypeUpdateAction[] = existing
        ? [{
            action: 'changeLabel',
            attributeName: existing.name,
            label: draft.label,
          }]
        : [{ action: 'addAttributeDefinition', attribute: draft }];
      return apiRoot.productTypes().withId({ ID: latest.id }).post({
        body: { version: latest.version, actions },
      }).execute().then((r) => r.body);
    }
  );
  return { outcome, resource };
}

async function upsertInventorySource(apiRoot: ByProjectKeyRequestBuilder, body: Input) {
  const draft = mapDabusInventorySourceToCtDraft(body);
  const current = await getOptional(() =>
    apiRoot.channels().withKey({ key: draft.key }).get().execute()
  );
  if (!current) {
    const resource = (
      await apiRoot.channels().post({
        body: {
          ...draft,
          custom: { type: { typeId: 'type', key: CUSTOM_TYPE_KEY }, fields: FIELDS },
        },
      }).execute()
    ).body;
    return { outcome: 'created' as const, resource };
  }
  const resource = await retryUpdate(
    () => apiRoot.channels().withKey({ key: draft.key }).get().execute().then((r) => r.body),
    async (latest) => {
      const actions: ChannelUpdateAction[] = [
        { action: 'changeName', name: draft.name! },
        ...(draft.description ? [{ action: 'changeDescription' as const, description: draft.description }] : []),
        { action: 'setAddress', address: draft.address },
        ...(await metadataActions(apiRoot, latest.custom as Custom | undefined)),
      ];
      return apiRoot.channels().withKey({ key: draft.key }).post({
        body: { version: latest.version, actions },
      }).execute().then((r) => r.body);
    }
  );
  return { outcome: 'updated' as const, resource };
}

async function upsertInventoryItem(apiRoot: ByProjectKeyRequestBuilder, body: Input) {
  const requestedSku = String(body.sku ?? '');
  const sku = await resolveInventorySku(apiRoot, requestedSku);
  const draft = mapDabusInventoryItemToCtDraft({ ...body, sku }, '');
  const current = await getOptional(() =>
    apiRoot.inventory().withKey({ key: draft.key! }).get().execute()
  );
  if (!current) {
    const resource = (
      await apiRoot.inventory().post({
        body: {
          ...draft,
          custom: { type: { typeId: 'type', key: CUSTOM_TYPE_KEY }, fields: FIELDS },
        },
      }).execute()
    ).body;
    return { outcome: 'created' as const, resource };
  }
  const resource = await retryUpdate(
    () => apiRoot.inventory().withKey({ key: draft.key! }).get().execute().then((r) => r.body),
    async (latest) => {
      const actions: InventoryEntryUpdateAction[] = [
        { action: 'changeQuantity', quantity: draft.quantityOnStock },
        ...(await metadataActions(apiRoot, latest.custom as Custom | undefined)),
      ];
      return apiRoot.inventory().withKey({ key: draft.key! }).post({
        body: { version: latest.version, actions },
      }).execute().then((r) => r.body);
    }
  );
  return { outcome: 'updated' as const, resource };
}

function productVariantSkus(product: Product): string[] {
  const data = [product.masterData.current, product.masterData.staged];
  return data.flatMap((catalogData) => [
    catalogData.masterVariant.sku,
    ...catalogData.variants.flatMap((variant) => variant.sku ? [variant.sku] : []),
  ].filter((value): value is string => Boolean(value)));
}

async function resolveInventorySku(
  apiRoot: ByProjectKeyRequestBuilder,
  sku: string
): Promise<string> {
  if (!sku.trim()) return sku;
  const escapedSku = escapedPredicateValue(sku);
  const exact = await apiRoot.products().get({
    queryArgs: {
      where: `masterData(current(masterVariant(sku = "${escapedSku}"))) or masterData(current(variants(sku = "${escapedSku}"))) or masterData(staged(masterVariant(sku = "${escapedSku}"))) or masterData(staged(variants(sku = "${escapedSku}")))`,
      limit: 1,
    },
  }).execute();
  const exactSku = exact.body.results
    .flatMap(productVariantSkus)
    .find((candidate) => candidate === sku);
  if (exactSku) return exactSku;

  const candidates = await apiRoot.products().get({
    queryArgs: { limit: 100 },
  }).execute();
  const normalizedSku = sku.toLocaleLowerCase();
  return candidates.body.results
    .flatMap(productVariantSkus)
    .find((candidate) => candidate.toLocaleLowerCase() === normalizedSku) ?? sku;
}

async function upsertOrder(apiRoot: ByProjectKeyRequestBuilder, body: Input) {
  const draft = mapDabusOrderToCtDraft(body);
  const current = await getOptional(() =>
    apiRoot.orders().withOrderNumber({ orderNumber: draft.orderNumber! }).get().execute()
  );
  if (!current) {
    const resource = (await apiRoot.orders().importOrder().post({
      body: draft,
    }).execute()).body;
    return { outcome: 'created' as const, resource };
  }
  const resource = await retryUpdate(
    () => apiRoot.orders().withOrderNumber({ orderNumber: draft.orderNumber! }).get().execute().then((r) => r.body),
    async (latest) => {
      const actions: OrderUpdateAction[] = [
        ...(latest.orderState === draft.orderState
          ? []
          : [{ action: 'changeOrderState' as const, orderState: draft.orderState! }]),
        ...(await metadataActions(apiRoot, latest.custom as Custom | undefined)),
      ];
      return apiRoot.orders().withId({ ID: latest.id }).post({
        body: { version: latest.version, actions },
      }).execute().then((r) => r.body);
    }
  );
  return { outcome: 'updated' as const, resource };
}

function shipmentPayload(body: Input): DabusShipment {
  const orderNumber =
    typeof body.order_number === 'string' ? body.order_number.trim() : '';
  const trackingNumber =
    typeof body.tracking_number === 'string'
      ? body.tracking_number.trim()
      : '';
  if (!orderNumber || !trackingNumber) {
    throw new CustomError(
      400,
      'Shipment requires order_number and tracking_number'
    );
  }
  const items = body.items;
  if (
    items !== undefined &&
    (!Array.isArray(items) ||
      items.some(
        (item) =>
          !isRecord(item) ||
          typeof item.sku !== 'string' ||
          typeof item.qty !== 'number'
      ))
  ) {
    throw new CustomError(400, 'Shipment items must contain sku and qty');
  }
  return {
    order_number: orderNumber,
    tracking_number: trackingNumber,
    ...(typeof body.carrier === 'string' ? { carrier: body.carrier } : {}),
    ...(typeof body.status === 'string' ? { status: body.status } : {}),
    ...(Array.isArray(items)
      ? {
          items: items as Array<{ sku: string; qty: number }>,
        }
      : {}),
  };
}

async function upsertShipment(apiRoot: ByProjectKeyRequestBuilder, body: Input) {
  const shipment = shipmentPayload(body);
  const current = await getOptional(() =>
    apiRoot
      .orders()
      .withOrderNumber({ orderNumber: shipment.order_number })
      .get()
      .execute()
  );
  if (!current) {
    throw new CustomError(
      404,
      `Order "${shipment.order_number}" was not found`
    );
  }

  const resource = await retryUpdate(
    () =>
      apiRoot
        .orders()
        .withId({ ID: current.id })
        .get()
        .execute()
        .then((response) => response.body),
    async (latest) => {
      const mapped = mapDabusShipmentToOrderActions(latest, shipment);
      if (mapped.action === 'unchanged') return latest;
      const actions: OrderUpdateAction[] = [
        ...mapped.actions.slice(0, 2),
        ...(await metadataActions(apiRoot, latest.custom as Custom | undefined)),
      ];
      return apiRoot
        .orders()
        .withId({ ID: latest.id })
        .post({
          body: { version: latest.version, actions },
        })
        .execute()
        .then((response) => response.body);
    }
  );
  const mapping = mapDabusShipmentToOrderActions(resource, shipment);
  return {
    outcome:
      mapping.action === 'unchanged' && resource.version === current.version
        ? ('unchanged' as const)
        : ('created' as const),
    resource,
  };
}

export async function upsertInbound(
  apiRoot: ByProjectKeyRequestBuilder,
  body: unknown,
  entity = detectInboundEntity(body)
): Promise<InboundResult> {
  if (!isRecord(body)) throw new CustomError(400, 'Webhook body must be an object');
  let result: Omit<InboundResult, 'entity'>;
  switch (entity) {
    case 'order':
      result = await upsertOrder(apiRoot, body);
      break;
    case 'category':
      result = await upsertCategory(apiRoot, body);
      break;
    case 'company':
      result = await upsertCompany(apiRoot, body);
      break;
    case 'customer':
      result = await upsertCustomer(apiRoot, body);
      break;
    case 'product':
      result = await upsertProduct(apiRoot, body);
      break;
    case 'attribute':
      result = await upsertAttribute(apiRoot, body);
      break;
    case 'inventory-source':
      result = await upsertInventorySource(apiRoot, body);
      break;
    case 'inventory-item':
      result = await upsertInventoryItem(apiRoot, body);
      break;
    case 'shipment':
      result = await upsertShipment(apiRoot, body);
      break;
  }
  return { entity, ...result };
}
