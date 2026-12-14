import { useLocales } from 'expo-localization';
import { useCallback } from 'react';

import { type Cents, type FormatMoneyOptions, formatMoney } from './money';

/** Money formatting in the device locale (follows the user's region settings). */
export function useMoney() {
  const [primary] = useLocales();
  const locale = primary?.languageTag ?? 'en-US';
  const decimalSeparator = primary?.decimalSeparator ?? '.';

  const format = useCallback(
    (cents: Cents, options?: Omit<FormatMoneyOptions, 'locale'>) => formatMoney(cents, { locale, ...options }),
    [locale],
  );

  return { format, locale, decimalSeparator };
}
