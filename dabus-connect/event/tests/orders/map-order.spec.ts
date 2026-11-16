import { mapOrder, type OrderForExport } from '../../src/orders/map-order';

const money = (centAmount: number) => ({
  type: 'centPrecision' as const,
  currencyCode: 'AUD',
  centAmount,
  fractionDigits: 2,
});

const order = {
  orderNumber: 'order-1',
  createdAt: '2026-11-16T00:00:00.000Z',
  customerEmail: 'shopper@example.com',
  locale: 'en-AU',
  billingAddress: {
    firstName: 'Ada',
    lastName: 'Test',
    streetName: 'Main Street',
    streetNumber: '2',
    country: 'AU',
  },
  customLineItems: [],
  taxedPrice: { totalGross: money(1100) },
  lineItems: [{
    variant: { sku: 'sku-1' },
    name: { 'en-AU': 'Example' },
    quantity: 2,
    taxedPrice: { totalNet: money(1000), totalGross: money(1100) },
  }],
} satisfies OrderForExport;

describe('DaBus order mapping', () => {
  it('maps totals, tax, customer, and ISO alpha-3 addresses', () => {
    const mapped = mapOrder(order, undefined, 'commercetools');
    expect(mapped.total).toBe(11);
    expect(mapped.addresses[0].country).toBe('AUS');
    expect(mapped.order_items[0]).toMatchObject({
      sku: 'sku-1', qty: 2, price: 5, price_incl_tax: 5.5, tax_amount: 1,
    });
    expect(mapped.customer).toEqual({
      email: 'shopper@example.com', first_name: 'Ada', last_name: 'Test',
    });
  });

  it('rejects orders without a stable order number or tax totals', () => {
    expect(() => mapOrder({ ...order, orderNumber: undefined }, undefined, 'ct'))
      .toThrow('order number');
    expect(() => mapOrder({ ...order, taxedPrice: undefined }, undefined, 'ct'))
      .toThrow('tax totals');
  });
});
