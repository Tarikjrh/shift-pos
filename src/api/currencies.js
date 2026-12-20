import { currencyFromRow } from 'src/money';

import { unwrap, supabase, unwrapList } from './client';

// ----------------------------------------------------------------------

export const currencyKeys = {
  all: ['currencies'],
  current: ['currencies', 'current'],
  list: ['currencies', 'list'],
  history: (code, page) => ['currencies', 'history', code, page],
};

/** Active currencies with their current rate (base currency has rate 1). */
export async function fetchCurrentRates() {
  const rows = unwrap(
    await supabase.from('current_exchange_rates').select('*').order('is_base', { ascending: false })
  );
  return rows.map((row) => ({ ...currencyFromRow(row), setBy: row.set_by }));
}

/** All currencies, including inactive ones (settings). */
export async function fetchCurrencies() {
  return unwrap(
    await supabase
      .from('currencies')
      .select('id, code, name, symbol, decimals, cash_rounding, is_base, is_active, sort')
      .is('deleted_at', null)
      .order('sort')
  );
}

export async function updateCurrency({ id, ...patch }) {
  return unwrap(await supabase.from('currencies').update(patch).eq('id', id).select().single());
}

export async function fetchRateHistory({ code, page = 0, pageSize = 10 }) {
  const from = page * pageSize;
  return unwrapList(
    await supabase
      .from('exchange_rates')
      .select('id, rate, effective_from, note, created_by', { count: 'exact' })
      .eq('currency_code', code)
      .is('deleted_at', null)
      .order('effective_from', { ascending: false })
      .range(from, from + pageSize - 1)
  );
}

/** Rates are history: setting a rate inserts a new row "as of now". */
export async function setExchangeRate({ code, rate, note }) {
  return unwrap(
    await supabase
      .from('exchange_rates')
      .insert({ currency_code: code, rate, note: note || null })
      .select()
      .single()
  );
}
