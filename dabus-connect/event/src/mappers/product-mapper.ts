import type { Product as CtProduct } from '@commercetools/platform-sdk';
import type { Product } from '../generated/dabus-client';

export type DabusProductWithCurrency = Product & { currency?: string };

export function mapProduct(product: CtProduct): DabusProductWithCurrency {
  const data = product.masterData.published === false
    ? product.masterData.staged
    : product.masterData.current;
  const variant = data.masterVariant;
  const price = variant.prices?.[0]?.value;
  const sku = variant.sku?.trim() || product.key || product.id;
  if (!price) throw new Error(`Product ${product.id} has no master price`);
  return {
    sku,
    name: data.name['en-US'],
    price: price.centAmount / 100,
    currency: price.currencyCode,
  };
}
