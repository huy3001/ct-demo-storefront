import type { Address, CentPrecisionMoney, Customer, LineItem, Order, TaxedItemPrice } from '@commercetools/platform-sdk';
import { alpha2ToAlpha3 } from 'i18n-iso-countries';

export type OrderForExport = Pick<Order,
  'orderNumber' | 'createdAt' | 'customerEmail' | 'customerId' | 'locale' |
  'billingAddress' | 'shippingAddress' | 'customLineItems'
> & {
  taxedPrice?: { totalGross: CentPrecisionMoney };
  lineItems: Array<Pick<LineItem, 'name' | 'quantity'> & {
    variant: { sku?: string };
    taxedPrice?: Pick<TaxedItemPrice, 'totalNet' | 'totalGross'>;
  }>;
};

type DabusAddress = {
  street1: string;
  country: string;
  address_type: 'billing' | 'shipping';
  street2?: string;
  city?: string;
  state?: string;
  postcode?: string;
  telephone?: string;
  company?: string;
  contact_name?: string;
  last_name?: string;
};

export type DabusOrder = {
  order_number: string;
  order_origin: string;
  customer: { email: string; first_name: string; last_name: string; identifier?: string };
  is_guest: boolean;
  currency: string;
  total: number;
  contact_email: string;
  order_items: Array<{
    sku: string;
    qty: number;
    price: number;
    price_incl_tax: number;
    row_total: number;
    row_total_incl_tax: number;
    tax_amount: number;
    name?: string;
  }>;
  addresses: DabusAddress[];
  created_at: string;
};

function required(value: string | undefined, field: string): string {
  if (!value?.trim()) throw new Error(`Missing required order field: ${field}`);
  return value;
}

function amount(money: CentPrecisionMoney): number {
  if (!Number.isSafeInteger(money.centAmount) || !Number.isInteger(money.fractionDigits) ||
      money.fractionDigits < 0 || money.fractionDigits > 20) {
    throw new Error('Invalid monetary amount');
  }
  return money.centAmount / 10 ** money.fractionDigits;
}

function mapAddress(address: Address, type: DabusAddress['address_type']): DabusAddress {
  const street = [address.streetName, address.streetNumber].filter(Boolean).join(' ');
  const country = alpha2ToAlpha3(address.country);
  if (!country) throw new Error('Unsupported address country');
  return {
    street1: required(street, `${type} street`),
    country,
    address_type: type,
    ...(address.additionalStreetInfo && { street2: address.additionalStreetInfo }),
    ...(address.city && { city: address.city }),
    ...(address.state && { state: address.state }),
    ...(address.postalCode && { postcode: address.postalCode }),
    ...(address.phone && { telephone: address.phone }),
    ...(address.company && { company: address.company }),
    ...(address.firstName && { contact_name: address.firstName }),
    ...(address.lastName && { last_name: address.lastName }),
  };
}

export function mapOrder(order: OrderForExport, customer: Customer | undefined, origin: string): DabusOrder {
  if (order.customLineItems.length) throw new Error('Custom line items cannot be mapped to DaBus');
  if (!order.taxedPrice) throw new Error('Order has no calculated tax totals');
  const address = order.billingAddress ?? order.shippingAddress;
  const email = required(order.customerEmail ?? customer?.email, 'customer email');
  const firstName = required(customer?.firstName ?? address?.firstName, 'customer first name');
  const lastName = required(customer?.lastName ?? address?.lastName, 'customer last name');
  const addresses: DabusAddress[] = [];
  if (order.billingAddress) addresses.push(mapAddress(order.billingAddress, 'billing'));
  if (order.shippingAddress) addresses.push(mapAddress(order.shippingAddress, 'shipping'));

  return {
    order_number: required(order.orderNumber, 'order number'),
    order_origin: required(origin, 'order origin'),
    customer: {
      email,
      first_name: firstName,
      last_name: lastName,
      ...(order.customerId && { identifier: order.customerId }),
    },
    is_guest: !order.customerId,
    currency: order.taxedPrice.totalGross.currencyCode,
    total: amount(order.taxedPrice.totalGross),
    contact_email: email,
    order_items: order.lineItems.map((item) => {
      if (!item.taxedPrice || item.quantity <= 0) {
        throw new Error('Order line has no calculated tax totals or quantity');
      }
      if (item.taxedPrice.totalNet.currencyCode !== order.taxedPrice?.totalGross.currencyCode ||
          item.taxedPrice.totalGross.currencyCode !== order.taxedPrice?.totalGross.currencyCode ||
          item.taxedPrice.totalNet.fractionDigits !== item.taxedPrice.totalGross.fractionDigits) {
        throw new Error('Order line monetary values do not match');
      }
      const net = amount(item.taxedPrice.totalNet);
      const gross = amount(item.taxedPrice.totalGross);
      const name = order.locale ? item.name[order.locale] : undefined;
      return {
        sku: required(item.variant.sku, 'line item SKU'),
        qty: item.quantity,
        price: net / item.quantity,
        price_incl_tax: gross / item.quantity,
        row_total: net,
        row_total_incl_tax: gross,
        tax_amount: (item.taxedPrice.totalGross.centAmount - item.taxedPrice.totalNet.centAmount) /
          10 ** item.taxedPrice.totalGross.fractionDigits,
        ...(name && { name }),
      };
    }),
    addresses,
    created_at: order.createdAt,
  };
}
