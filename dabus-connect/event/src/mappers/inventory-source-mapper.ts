import type { Channel } from '@commercetools/platform-sdk';
import type { InventorySource } from '../generated/dabus-client';

export function mapInventorySource(channel: Channel): InventorySource {
  if (!channel.key) throw new Error(`Channel ${channel.id} has no key`);
  const contactName = [channel.address?.firstName, channel.address?.lastName]
    .filter(Boolean)
    .join(' ');
  return {
    code: channel.key,
    name: channel.name?.['en-US'],
    description: channel.description?.['en-US'],
    enabled: true,
    email: channel.address?.email,
    contactName: contactName || undefined,
    countryId: channel.address?.country,
    regionCode: channel.address?.state,
    city: channel.address?.city,
    street: channel.address?.streetName,
    postcode: channel.address?.postalCode,
    phone: channel.address?.phone,
  };
}
