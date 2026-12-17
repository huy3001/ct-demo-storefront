import type { Category } from '@commercetools/platform-sdk';
import type { Category as DabusCategory } from '../generated/dabus-client';

export function mapCategory(category: Category): DabusCategory {
  return {
    code: category.key || category.slug['en-US'],
    name: category.name['en-US'],
    parentCode: category.parent
      ? (() => {
          const reference = category.parent as { id?: string; key?: unknown };
          return typeof reference.key === 'string' ? reference.key : reference.id;
        })()
      : undefined,
    position:
      category.orderHint && Number.isFinite(Number(category.orderHint))
        ? Number(category.orderHint)
        : undefined,
  };
}
