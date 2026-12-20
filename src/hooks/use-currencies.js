import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { formatMoney } from 'src/money';
import { currencyKeys, fetchCurrentRates } from 'src/api';

// ----------------------------------------------------------------------

/**
 * Active currencies with their current rate, and a formatter for any of them.
 * const { currencies, base, byCode, format } = useCurrencies(); format(12.5, 'LBP')
 */
export function useCurrencies() {
  const rates = useQuery({ queryKey: currencyKeys.current, queryFn: fetchCurrentRates });

  return useMemo(() => {
    const currencies = rates.data ?? [];
    const byCode = Object.fromEntries(currencies.map((c) => [c.code, c]));
    const base = currencies.find((c) => c.isBase) ?? null;

    const format = (amount, code) => {
      if (amount === null || amount === undefined || amount === '') return '—';
      const currency = byCode[code] ?? { code: code ?? base?.code ?? 'USD', decimals: 2 };
      return formatMoney(Number(amount), currency);
    };

    return { currencies, base, byCode, format, isPending: rates.isPending };
  }, [rates.data, rates.isPending]);
}
