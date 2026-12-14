import type { ExpenseCategory } from '@settlr/api-types';

import type { MaterialSymbolName, SFSymbolName } from '@/components/icon';

export interface CategoryOption {
  value: ExpenseCategory;
  label: string;
  ios: SFSymbolName;
  android: MaterialSymbolName;
}

// The categories of the website (RECEIPT_CATEGORIES in src/lib/receipts.ts, typed as
// ExpenseCategory in the shared API types). The check below fails to compile if one is missing.
const LIST = [
  { value: 'food', label: 'Food & drink', ios: 'fork.knife', android: 'restaurant' },
  { value: 'groceries', label: 'Groceries', ios: 'cart', android: 'shopping_cart' },
  { value: 'transport', label: 'Transport', ios: 'car', android: 'directions_car' },
  { value: 'travel', label: 'Travel', ios: 'airplane', android: 'flight' },
  { value: 'accommodation', label: 'Accommodation', ios: 'bed.double', android: 'hotel' },
  { value: 'entertainment', label: 'Entertainment', ios: 'ticket', android: 'local_activity' },
  { value: 'shopping', label: 'Shopping', ios: 'bag', android: 'shopping_bag' },
  { value: 'utilities', label: 'Utilities', ios: 'bolt', android: 'bolt' },
  { value: 'rent', label: 'Rent', ios: 'house', android: 'home' },
  { value: 'health', label: 'Health', ios: 'cross.case', android: 'medical_services' },
  { value: 'other', label: 'Other', ios: 'tag', android: 'sell' },
] as const satisfies readonly CategoryOption[];

export const CATEGORIES: readonly CategoryOption[] = LIST;

type Missing = Exclude<ExpenseCategory, (typeof LIST)[number]['value']>;
// If this line fails, a category from ExpenseCategory is missing from CATEGORIES.
const allCategoriesListed: [Missing] extends [never] ? true : Missing = true;
void allCategoriesListed;

export function categoryOption(value: string | null | undefined): CategoryOption | null {
  const key = value?.trim().toLowerCase();
  return CATEGORIES.find((option) => option.value === key) ?? null;
}

/** A category's name, also for older expenses, where it can be any text ("home" is "Home"). */
export function categoryLabel(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  return categoryOption(text)?.label ?? text.charAt(0).toUpperCase() + text.slice(1);
}
