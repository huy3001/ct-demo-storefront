import type { Customer as CtCustomer } from '@commercetools/platform-sdk';
import type { Customer } from '../generated/dabus-client';

export function mapCustomer(customer: CtCustomer): Customer {
  return {
    identifier: customer.key || customer.id,
    email: customer.email,
    firstName: customer.firstName || '',
    lastName: customer.lastName || '',
  };
}
