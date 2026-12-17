import type { Product as CtProduct } from '@commercetools/platform-sdk';
import type { Product } from '../generated/dabus-client';

export type DabusProductWithCurrency = Product & { currency?: string };

export function mapProduct(product: CtProduct): DabusProductWithCurrency {
  const data =
    product.masterData.current ?? product.masterData.staged;
  const variant = data.masterVariant;
  const price = variant.prices?.[0]?.value;
  if (!variant.sku) throw new Error(`Product ${product.id} has no master SKU`);
  if (!price) throw new Error(`Product ${product.id} has no master price`);
  return {
    sku: variant.sku,
    name: data.name['en-US'],
    price: price.centAmount / 100,
    currency: price.currencyCode,
  };
}
