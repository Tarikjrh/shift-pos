import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';

import { formatMoney } from 'src/money';
import { currencyKeys, fetchCurrentRates } from 'src/api';

// ----------------------------------------------------------------------

// Left-to-right isolate (invisible): "$8.00", "LBP 1,790,000" or "-$3.80" keep their order
// inside Arabic text ("ادفع $34.20", not "ادفع 34.20$").
const LTR = (text) => `\u2066${text}\u2069`;

/**
 * Active currencies with their current rate, and a formatter for any of them.
 * const { currencies, base, byCode, format } = useCurrencies(); format(12.5, 'LBP')
 * In a right-to-left language the amount comes isolated (see LTR above).
 */
export function useCurrencies() {
  const rates = useQuery({ queryKey: currencyKeys.current, queryFn: fetchCurrentRates });
  const { i18n } = useTranslation();
  const rtl = i18n.dir(i18n.resolvedLanguage) === 'rtl';

  return useMemo(() => {
    const currencies = rates.data ?? [];
    const byCode = Object.fromEntries(currencies.map((c) => [c.code, c]));
    const base = currencies.find((c) => c.isBase) ?? null;

    const format = (amount, code) => {
      if (amount === null || amount === undefined || amount === '') return '—';
      const currency = byCode[code] ?? { code: code ?? base?.code ?? 'USD', decimals: 2 };
      const text = formatMoney(Number(amount), currency);
      return rtl ? LTR(text) : text;
    };

    return { currencies, base, byCode, format, isPending: rates.isPending };
  }, [rates.data, rates.isPending, rtl]);
}
