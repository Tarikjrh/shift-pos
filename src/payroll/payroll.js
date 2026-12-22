// i18n-namespace: staff
import { roundTo } from 'src/money';
import { fixedT } from 'src/locales/t-key';

const t = fixedT('staff');

// ----------------------------------------------------------------------

/**
 * Time, commission and pay math, with the same rules as the database
 * (supabase/migrations/*_staff_payroll.sql). Same test numbers in src/payroll/payroll.test.js
 * and supabase/tests/database/85_staff_payroll.test.sql: change both together.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** 'YYYY-MM-DD' -> UTC midnight (dates only, no time zone involved). */
const toUtc = (date) => {
  const [y, m, d] = String(date).slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/** The Monday of a date's week, as 'YYYY-MM-DD'. */
export function weekStart(date) {
  const at = toUtc(date);
  const dow = (new Date(at).getUTCDay() + 6) % 7; // Monday = 0
  return new Date(at - dow * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Regular / overtime minutes from minutes per local day: per day, or per week (Monday to
 * Sunday), minutes beyond `afterHours` are overtime. Mirrors private.split_overtime.
 * days: [{ date: 'YYYY-MM-DD', minutes }]
 */
export function splitOvertime(days, { period = 'week', afterHours = 48 } = {}) {
  const limit = Number(afterHours) * 60;
  const buckets = new Map();
  (days ?? []).forEach(({ date, minutes }) => {
    const key = period === 'day' ? String(date).slice(0, 10) : weekStart(date);
    buckets.set(key, (buckets.get(key) ?? 0) + Number(minutes || 0));
  });
  let regular = 0;
  let overtime = 0;
  buckets.forEach((minutes) => {
    regular += Math.min(minutes, limit);
    overtime += Math.max(minutes - limit, 0);
  });
  return { regular, overtime };
}

/** "8h 30m" from minutes. */
export function formatMinutes(minutes) {
  const total = Math.round(Number(minutes) || 0);
  const sign = total < 0 ? '−' : '';
  const h = Math.floor(Math.abs(total) / 60);
  const m = Math.abs(total) % 60;
  if (h === 0) return sign + t('{{m}}m', { m });
  return sign + (m ? t('{{h}}h {{m}}m', { h, m }) : t('{{h}}h', { h }));
}

/** Hours as a decimal ("8.5"), for exports. */
export const minutesToHours = (minutes) => roundTo((Number(minutes) || 0) / 60, 2);

// Commissions ----------------------------------------------------------

/**
 * Commission on a line: % of the line before tax, or a fixed amount per item.
 * Mirrors private.commission_amount (base = line total - tax).
 */
export function lineCommission({ rateType, rate, quantity, total, taxAmount = 0 }, decimals = 2) {
  const base = Number(total) - Number(taxAmount || 0);
  if (rateType === 'percent') return roundTo((base * Number(rate)) / 100, decimals);
  if (rateType === 'fixed') return roundTo(Number(rate) * Number(quantity), decimals);
  return 0;
}

/**
 * The share of what a line carries for `quantity` of the `remaining` units: refunds take it
 * back by quantity, and the last units take what's left. Mirrors private.commission_share.
 */
export function commissionShare(carried, quantity, remaining, decimals = 2) {
  if (remaining <= 0) return 0;
  if (quantity >= remaining) return Number(carried);
  return roundTo((Number(carried) * quantity) / remaining, decimals);
}

/**
 * The rule that applies: product > category (nearest up the tree) > staff > business default.
 * rules: commission_rules rows; categoryPath: [category id, parent id, …] nearest first.
 */
export function resolveRule(rules, { productId, categoryPath = [], staffId }) {
  const live = (rules ?? []).filter((r) => !r.deleted_at);
  return (
    live.find((r) => r.scope === 'product' && r.product_id === productId) ??
    categoryPath
      .map((id) => live.find((r) => r.scope === 'category' && r.category_id === id))
      .find(Boolean) ??
    live.find((r) => r.scope === 'staff' && r.staff_id === staffId) ??
    live.find((r) => r.scope === 'default') ??
    null
  );
}

/** "10%" or "$2.00 / item". */
export function describeRate(rule, format = (v) => String(v)) {
  if (!rule) return '—';
  return rule.rate_type === 'percent'
    ? `${Number(rule.rate)}%`
    : t('{{amount}} / item', { amount: format(Number(rule.rate)) });
}

// Pay ------------------------------------------------------------------

/**
 * How many months a period covers: per calendar month, its days in the period / its days.
 * Rounded to 6 places like private.month_fraction. Dates are 'YYYY-MM-DD'.
 */
export function monthFraction(start, end) {
  const s = toUtc(start);
  const e = toUtc(end);
  if (e < s) return 0;
  let total = 0;
  let cursor = new Date(s);
  cursor = Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), 1);
  while (cursor <= e) {
    const month = new Date(cursor);
    const next = Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1);
    const daysInMonth = Math.round((next - cursor) / DAY_MS);
    const from = Math.max(s, cursor);
    const to = Math.min(e, next - DAY_MS);
    total += (Math.round((to - from) / DAY_MS) + 1) / daysInMonth;
    cursor = next;
  }
  return roundTo(total, 6);
}

/**
 * One payroll line (base currency). Mirrors private.pay_line.
 * input: { payType: none|salary|hourly, salary, hourlyRate, overtimeRate, multiplier, monthFraction,
 *          regularMinutes, overtimeMinutes, basePayManual, commissions, bonuses, deductions, advances }
 */
export function payLine(input, decimals = 2) {
  const n = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  const r = (v) => roundTo(Number(v) || 0, decimals);
  const type = input.payType ?? 'none';
  const hourly = n(input.hourlyRate) ?? 0;

  const manual = n(input.basePayManual);
  const basePay =
    manual !== null
      ? r(manual)
      : type === 'salary'
        ? r((n(input.salary) ?? 0) * (n(input.monthFraction) ?? 0))
        : 0;

  let hoursPay = 0;
  let overtimeRate = 0;
  if (type === 'hourly') {
    hoursPay = r(((n(input.regularMinutes) ?? 0) * hourly) / 60);
    overtimeRate = n(input.overtimeRate) ?? roundTo(hourly * (n(input.multiplier) ?? 1), 4);
  } else if (type === 'salary') {
    overtimeRate = n(input.overtimeRate) ?? 0;
  }
  const overtimePay = r(((n(input.overtimeMinutes) ?? 0) * overtimeRate) / 60);

  const commissions = r(input.commissions);
  const bonuses = r(input.bonuses);
  const deductions = r(input.deductions);
  const advances = r(input.advances);
  const gross = r(basePay + hoursPay + overtimePay + commissions + bonuses);
  const net = r(gross - deductions - advances);

  return {
    basePay,
    hoursPay,
    overtimeRate,
    overtimePay,
    commissions,
    bonuses,
    deductions,
    advances,
    gross,
    net,
  };
}

/**
 * The net per pay currency: each part's share in base (the last part takes the rest), then
 * converted at `rates` and rounded to the currency's decimals. Mirrors private.split_pay.
 * split: [{ currency, percent }] (empty = all in `baseCurrency`)
 * rates: { USD: 1, LBP: 89500 }; currencyDecimals: { USD: 2, LBP: 0 }
 */
export function splitPay(
  net,
  split,
  { rates, currencyDecimals = {}, baseCurrency = 'USD', decimals = 2 }
) {
  const parts = split?.length ? split : [{ currency: baseCurrency, percent: 100 }];
  let left = Number(net);
  return parts.map((part, i) => {
    const share =
      i === parts.length - 1
        ? roundTo(left, decimals)
        : roundTo((Number(net) * part.percent) / 100, decimals);
    left -= share;
    const rate = Number(rates?.[part.currency]);
    return {
      currency: part.currency,
      percent: Number(part.percent),
      amountBase: share,
      rate,
      amount: Number.isFinite(rate)
        ? roundTo(share * rate, currencyDecimals[part.currency] ?? 2)
        : null,
    };
  });
}

/** Errors in a pay split, or [] (mirrors the staff_pay guard). */
export function splitErrors(split) {
  if (!split?.length) return [];
  const errors = [];
  const seen = new Set();
  let total = 0;
  split.forEach((part) => {
    if (!part.currency) errors.push(t('Pick a currency for each part.'));
    else if (seen.has(part.currency))
      errors.push(t('{{currency}} is listed twice.', { currency: part.currency }));
    seen.add(part.currency);
    const p = Number(part.percent);
    if (!(p > 0 && p <= 100)) errors.push(t('Each part is more than 0% and at most 100%.'));
    total += p || 0;
  });
  if (roundTo(total, 4) !== 100)
    errors.push(t('The split adds up to {{total}}%, not 100%.', { total: roundTo(total, 4) }));
  return [...new Set(errors)];
}
