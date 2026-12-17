import type { BusinessUnit } from '@commercetools/platform-sdk';
import type { Company } from '../generated/dabus-client';

export function mapCompany(company: BusinessUnit): Company {
  if (!company.key) throw new Error(`Business Unit ${company.id} has no key`);
  return {
    identifier: company.key,
    name: company.name,
    email: company.contactEmail,
  };
}
