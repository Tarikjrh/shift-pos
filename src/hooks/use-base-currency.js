import { useQuery } from '@tanstack/react-query';

import { formatMoney } from 'src/money';
import { currencyKeys, fetchCurrentRates } from 'src/api';

// ----------------------------------------------------------------------

const FALLBACK = { code: 'USD', symbol: '$', decimals: 2, isBase: true, rate: 1 };

/**
 * The base currency (everything is priced in it) and a formatter.
 * const { currency, format } = useBaseCurrency(); format(12.5) -> "$12.50"
 */
export function useBaseCurrency() {
  const rates = useQuery({ queryKey: currencyKeys.current, queryFn: fetchCurrentRates });
  const currency = rates.data?.find((c) => c.isBase) ?? FALLBACK;

  return {
    currency,
    format: (amount) =>
      amount === null || amount === undefined || amount === ''
        ? '—'
        : formatMoney(Number(amount), currency),
  };
}
