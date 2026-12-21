// ----------------------------------------------------------------------
// Pure helpers for the time, commission and payroll screens (unit-tested in
// payroll-utils.test.js). Dates are 'YYYY-MM-DD' in the device's time zone.
// ----------------------------------------------------------------------

export const TIME_PERIODS = {
  this_week: 'This week',
  last_week: 'Last week',
  this_month: 'This month',
  last_month: 'Last month',
  custom: 'Pick dates',
};

const pad = (n) => String(n).padStart(2, '0');

/** A Date (local) -> 'YYYY-MM-DD'. */
export const toDateString = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 'YYYY-MM-DD' -> local midnight. */
export const fromDateString = (s) => {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, m - 1, d);
};

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/**
 * { from, to } dates (both included) for a period key. Weeks run Monday to Sunday.
 * 'custom' uses the given from / to.
 */
export function periodDates(key, now = new Date(), custom = {}) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = addDays(today, -((today.getDay() + 6) % 7));
  const range = {
    this_week: [monday, addDays(monday, 6)],
    last_week: [addDays(monday, -7), addDays(monday, -1)],
    this_month: [
      new Date(today.getFullYear(), today.getMonth(), 1),
      new Date(today.getFullYear(), today.getMonth() + 1, 0),
    ],
    last_month: [
      new Date(today.getFullYear(), today.getMonth() - 1, 1),
      new Date(today.getFullYear(), today.getMonth(), 0),
    ],
  }[key];
  if (range) return { from: toDateString(range[0]), to: toDateString(range[1]) };
  if (key === 'custom' && custom.from && custom.to && custom.from <= custom.to) {
    return { from: custom.from, to: custom.to };
  }
  return null;
}

/** Dates (both included) -> { from, to } ISO instants for list filters (`to` excluded). */
export function datesToIso(dates) {
  if (!dates) return {};
  return {
    from: fromDateString(dates.from).toISOString(),
    to: addDays(fromDateString(dates.to), 1).toISOString(),
  };
}

/** ISO instant -> 'YYYY-MM-DDTHH:mm' for a datetime-local input (device time). */
export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${toDateString(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 'YYYY-MM-DDTHH:mm' (device time) -> ISO instant, or null. */
export function fromLocalInput(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Checks a shift typed in the dialog. Returns [] or messages (the server checks again).
 * entry: { clockIn, clockOut, breaks: [{ start, end }] } as datetime-local strings
 */
export function shiftErrors({ clockIn, clockOut, breaks = [] }) {
  const errors = [];
  const t = (v) => (v ? new Date(v).getTime() : null);
  const start = t(clockIn);
  const end = t(clockOut);
  if (!start) errors.push('When did the shift start?');
  if (start && end && end <= start) errors.push('Clock-out must be after clock-in.');
  if (start && end && end - start > 24 * 3600 * 1000)
    errors.push('A shift can’t be longer than 24 hours.');
  let previousEnd = null;
  breaks.forEach((b, i) => {
    const bs = t(b.start);
    const be = t(b.end);
    if (!bs) errors.push(`Break ${i + 1}: when did it start?`);
    else if (!be && (end || i < breaks.length - 1)) errors.push(`Break ${i + 1}: when did it end?`);
    else if ((start && bs < start) || (end && be > end) || (be && be <= bs))
      errors.push(`Break ${i + 1} must be within the shift and end after it starts.`);
    else if (previousEnd && bs < previousEnd) errors.push('Breaks can’t overlap.');
    previousEnd = be;
  });
  return errors;
}

/** Minutes worked in a typed shift (open shifts / breaks count until `now`). */
export function shiftMinutes({ clockIn, clockOut, breaks = [] }, now = new Date()) {
  if (!clockIn) return 0;
  const end = clockOut ? new Date(clockOut) : now;
  const total = (end - new Date(clockIn)) / 60000;
  const off = breaks.reduce((sum, b) => {
    if (!b.start) return sum;
    const be = b.end ? new Date(b.end) : end;
    return sum + Math.max(0, (be - new Date(b.start)) / 60000);
  }, 0);
  return Math.max(0, Math.round(total - off));
}

/**
 * The period a new payroll run should cover: after the last run, to the end of that month;
 * with no run yet, last month.
 */
export function nextRunPeriod(lastRun, now = new Date()) {
  if (lastRun?.period_end) {
    const start = addDays(fromDateString(lastRun.period_end), 1);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
    return { start: toDateString(start), end: toDateString(end) };
  }
  const range = periodDates('last_month', now);
  return { start: range.from, end: range.to };
}

/** "1 – 31 Dec 2026" */
export function formatPeriod(start, end) {
  if (!start || !end) return '';
  const s = fromDateString(start);
  const e = fromDateString(end);
  const month = (d) => d.toLocaleString('en-GB', { month: 'short' });
  if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth()) {
    return `${s.getDate()} – ${e.getDate()} ${month(e)} ${e.getFullYear()}`;
  }
  if (s.getFullYear() === e.getFullYear()) {
    return `${s.getDate()} ${month(s)} – ${e.getDate()} ${month(e)} ${e.getFullYear()}`;
  }
  return `${s.getDate()} ${month(s)} ${s.getFullYear()} – ${e.getDate()} ${month(e)} ${e.getFullYear()}`;
}

/** Rows of a payroll run for the CSV export (one per person and pay currency). */
export function payrollCsvRows(detail) {
  const rows = [];
  (detail?.lines ?? []).forEach((line) => {
    const base = {
      staff: line.staff_name,
      pay_type: line.pay_type,
      regular_hours: Math.round((Number(line.regular_minutes) / 60) * 100) / 100,
      overtime_hours: Math.round((Number(line.overtime_minutes) / 60) * 100) / 100,
      base_pay: Number(line.base_pay),
      hours_pay: Number(line.hours_pay),
      overtime_pay: Number(line.overtime_pay),
      commissions: Number(line.commissions),
      bonuses: Number(line.bonuses),
      deductions: Number(line.deductions),
      advances: Number(line.advances),
      gross: Number(line.gross),
      net: Number(line.net),
      currency: detail.run.currency,
    };
    const amounts = line.amounts?.length ? line.amounts : [{}];
    amounts.forEach((a) => {
      rows.push({
        ...base,
        pay_currency: a.currency ?? '',
        pay_percent: a.percent ?? '',
        pay_amount: a.amount ?? '',
        pay_rate: a.rate ?? '',
      });
    });
  });
  return rows;
}

export const PAYROLL_CSV_COLUMNS = [
  'staff',
  'pay_type',
  'regular_hours',
  'overtime_hours',
  'base_pay',
  'hours_pay',
  'overtime_pay',
  'commissions',
  'bonuses',
  'deductions',
  'advances',
  'gross',
  'net',
  'currency',
  'pay_currency',
  'pay_percent',
  'pay_amount',
  'pay_rate',
];
