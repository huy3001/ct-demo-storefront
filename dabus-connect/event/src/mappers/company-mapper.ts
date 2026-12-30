import type { BusinessUnit } from '@commercetools/platform-sdk';
import type { Company } from '../generated/dabus-client';

export interface DabusCompanyAssociate {
  email?: string;
  customer_id: string;
  roles: string[];
  inheritance?: string;
}

export interface DabusCompany extends Company {
  status?: string;
  associates: DabusCompanyAssociate[];
}

export function mapCompany(company: BusinessUnit): DabusCompany {
  if (!company.key) throw new Error(`Business Unit ${company.id} has no key`);
  return {
    identifier: company.key,
    name: company.name,
    email: company.contactEmail,
    status: company.status,
    associates: (company.associates ?? []).map((associate) => ({
      ...(associate.customer.obj?.email
        ? { email: associate.customer.obj.email }
        : {}),
      customer_id: associate.customer.id,
      roles: associate.associateRoleAssignments
        .map((assignment) => assignment.associateRole.key)
        .filter((key): key is string => Boolean(key)),
      ...(associate.associateRoleAssignments[0]
        ? { inheritance: associate.associateRoleAssignments[0].inheritance }
        : {}),
    })),
  };
}
