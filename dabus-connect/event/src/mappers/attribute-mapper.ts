import type { AttributeDefinition } from '@commercetools/platform-sdk';
import type { Attribute } from '../generated/dabus-client';

export function mapAttribute(attribute: AttributeDefinition): Attribute {
  return {
    code: attribute.name,
    label: attribute.label?.['en-US'] || attribute.name,
    type: attribute.type?.name || 'text',
    options: [],
  };
}
