// ----------------------------------------------------------------------

/**
 * Money helpers for display and the till (see docs/PLAN.md §8).
 *
 * - The base currency (USD) is what everything is priced in.
 * - A rate is "units of currency per 1 base unit" (LBP 89,500).
 * - Cash in a currency is rounded to its `cashRounding` step (USD 0.01, LBP 5,000).
 *
 * The database recomputes and stores the authoritative amounts when a sale is
 * completed. These helpers must match it, so keep them small and tested.
 *
 * Currency objects look like rows of `current_exchange_rates`:
 *   { code, symbol, decimals, cashRounding, isBase, rate }
 */

/** Rounds half away from zero to `decimals` places, avoiding float artifacts (1.005 -> 1.01). */
export function roundTo(value, decimals = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  const scaled = Math.abs(value) * factor;
  const rounded = Math.round(Number(scaled.toPrecision(15))) / factor;
  return Math.sign(value) * rounded || 0;
}

function decimalsOf(step) {
  const text = String(step);
  return text.includes('.') ? text.split('.')[1].length : 0;
}

/**
 * Rounds to a multiple of `step`.
 * mode: 'nearest' (half up) | 'up' | 'down'
 */
export function roundToStep(value, step, mode = 'nearest') {
  if (!step || step <= 0) return value;

  const ratio = Number((value / step).toPrecision(15));
  const fn = { nearest: Math.round, up: Math.ceil, down: Math.floor }[mode] ?? Math.round;
  const units = value < 0 ? -fn(-ratio) : fn(ratio);

  return roundTo(units * step, decimalsOf(step));
}

/** Base amount -> amount in `currency` (not cash-rounded). */
export function fromBase(amountBase, currency) {
  if (currency.isBase) return roundTo(amountBase, currency.decimals);
  return roundTo(amountBase * currency.rate, currency.decimals);
}

/** Amount in `currency` -> base amount, kept at 6 decimals for accuracy. */
export function toBase(amount, currency) {
  if (currency.isBase) return amount;
  return roundTo(amount / currency.rate, 6);
}

/** What a customer pays in cash for `amountBase` in `currency` (rounded to the cash step). */
export function cashAmount(amountBase, currency, mode = 'nearest') {
  return roundToStep(
    amountBase * (currency.isBase ? 1 : currency.rate),
    currency.cashRounding,
    mode
  );
}

/**
 * State of a payment in progress.
 *
 * @param {number} totalBase Sale total in the base currency.
 * @param {{ amount: number, currency: object }[]} payments Tenders so far.
 * @param {object[]} currencies Currencies to show "still due" / "change" in.
 * @returns {{
 *   paidBase: number, remainingBase: number, changeBase: number, isPaid: boolean,
 *   due: Record<string, number>, change: Record<string, number>
 * }}
 *   `due`: cash amount still to pay, per currency code (0 when paid).
 *   `change`: change to give back, per currency code (0 when nothing is owed).
 */
export function paymentBalance(totalBase, payments, currencies) {
  const paidBase = payments.reduce((sum, p) => sum + toBase(p.amount, p.currency), 0);
  const diff = roundTo(paidBase - totalBase, 6);

  const remainingBase = diff < 0 ? -diff : 0;
  const changeBase = diff > 0 ? diff : 0;

  const due = {};
  const change = {};

  currencies.forEach((currency) => {
    due[currency.code] = remainingBase ? cashAmount(remainingBase, currency, 'nearest') : 0;
    change[currency.code] = changeBase ? cashAmount(changeBase, currency, 'nearest') : 0;
  });

  // Paid when what's left rounds to nothing in the base currency's cash step.
  const base = currencies.find((c) => c.isBase);
  const isPaid = remainingBase === 0 || (base ? cashAmount(remainingBase, base) === 0 : false);

  return {
    paidBase: roundTo(paidBase, 6),
    remainingBase: roundTo(remainingBase, 6),
    changeBase: roundTo(changeBase, 6),
    isPaid,
    due,
    change,
  };
}

// ----------------------------------------------------------------------

/**
 * Formats an amount for display.
 * formatMoney(1234.5, usd) -> "$1,234.50"; formatMoney(895000, lbp) -> "LBP 895,000"
 */
export function formatMoney(amount, currency, locale = 'en-US') {
  const value = Number.isFinite(amount) ? amount : 0;

  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currency.code,
      currencyDisplay: currency.code === 'USD' ? 'narrowSymbol' : 'code',
      minimumFractionDigits: currency.decimals,
      maximumFractionDigits: currency.decimals,
    }).format(value);
  } catch {
    return `${currency.symbol ?? currency.code} ${value.toFixed(currency.decimals)}`;
  }
}

/** Maps a `current_exchange_rates` row (snake_case) to the shape these helpers use. */
export function currencyFromRow(row) {
  return {
    code: row.code,
    name: row.name,
    symbol: row.symbol,
    decimals: Number(row.decimals),
    cashRounding: Number(row.cash_rounding),
    isBase: Boolean(row.is_base),
    rate: row.rate == null ? null : Number(row.rate),
    effectiveFrom: row.effective_from ?? null,
  };
}
