// i18n-namespace: reports
import dayjs from 'dayjs';

import { DEFAULT_DAYS, DEFAULT_PERIOD } from './report-defs';

// ----------------------------------------------------------------------
// Pure helpers for the report screens (unit-tested in report-utils.test.js).
// Dates are 'YYYY-MM-DD'; the server reads them as days in the business time zone.
// Helpers that build text take the screen's `t` (useTranslate('reports')); without one they
// return English (the PDF export, tests).
// ----------------------------------------------------------------------

/** English `t` (fills {{placeholders}}): the default when no translation is passed in. */
export const english = (key, vars = {}) =>
  String(key).replace(/{{\s*(\w+)\s*}}/g, (_m, name) => String(vars[name] ?? ''));

const pad = (n) => String(n).padStart(2, '0');
const toDateString = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** { from, to } (both included) for a period key, or null when 'custom' isn't complete. */
export function reportPeriod(key = DEFAULT_PERIOD, now = new Date(), custom = {}) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const ranges = {
    today: [today, today],
    yesterday: [addDays(today, -1), addDays(today, -1)],
    last_7_days: [addDays(today, -6), today],
    last_30_days: [addDays(today, -29), today],
    this_month: [new Date(today.getFullYear(), today.getMonth(), 1), today],
    last_month: [
      new Date(today.getFullYear(), today.getMonth() - 1, 1),
      new Date(today.getFullYear(), today.getMonth(), 0),
    ],
    this_year: [new Date(today.getFullYear(), 0, 1), today],
  };
  const range = ranges[key];
  if (range) return { from: toDateString(range[0]), to: toDateString(range[1]) };
  if (key === 'custom' && custom.from && custom.to && custom.from <= custom.to) {
    return { from: custom.from, to: custom.to };
  }
  return null;
}

/**
 * URL filters -> the filters run_report takes. The location filter's blank choice is the
 * working location; 'all' means every location the person works at.
 * Returns null while a custom period isn't complete.
 */
export function serverFilters(
  def,
  filters = {},
  { workingLocationId = null, now = new Date() } = {}
) {
  const uses = (f) => def.filters.includes(f);
  const out = {};
  if (uses('period')) {
    const dates = reportPeriod(filters.period || DEFAULT_PERIOD, now, filters);
    if (!dates) return null;
    Object.assign(out, dates);
  }
  if (uses('group')) out.group = filters.group || 'day';
  if (uses('location')) {
    const location = filters.location === 'all' ? null : filters.location || workingLocationId;
    if (location) out.location_id = location;
  }
  if (uses('staff') && filters.staff) out.staff_id = filters.staff;
  if (uses('category') && filters.category) out.category_id = filters.category;
  if (uses('expense_category') && filters.expense_category) {
    out.expense_category_id = filters.expense_category;
  }
  if (uses('currency') && filters.currency) out.currency = filters.currency;
  if (uses('days')) out.days = Number(filters.days) || DEFAULT_DAYS[def.key] || 60;
  return out;
}

/** Columns the person may see (costs only with products.view_cost / reports.financial). */
export function visibleColumns(def, { canCost = false, canPurchaseCost = false } = {}) {
  return def.columns.filter((c) => (!c.cost || canCost) && (!c.purchaseCost || canPurchaseCost));
}

/** Keys the server should add up. */
export function totalKeys(columns) {
  const keys = new Set();
  columns.forEach((c) => {
    if (c.total) keys.add(c.key);
    if (c.ratio) {
      keys.add(c.ratio[0]);
      keys.add(c.ratio[1]);
    }
  });
  return [...keys];
}

/** A column's value on the totals line (sums, or a ratio of two sums), or null. */
export function totalValue(column, totals = {}) {
  if (column.total) return totals[column.key] ?? null;
  if (column.ratio) {
    const [top, bottom, scale = 1] = column.ratio;
    const b = Number(totals[bottom]);
    if (!b) return null;
    return Math.round((Number(totals[top]) / b) * scale * 100) / 100;
  }
  return null;
}

/** The server-side sort field for a grid column. */
export const sortFieldOf = (def, field) =>
  def.columns.find((c) => c.key === field)?.sortField ?? field;

/** Columns for report_csv (labels in the screen's language when `t` is given). */
export function csvColumns(columns, t = english) {
  return columns.map((c) => ({ key: c.key, label: t(c.label), type: c.type }));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * '2026-12-21' -> '21 Dec' (day / week) or 'Dec 2026' (month). With `t`, in the app's language
 * (month names from dayjs's locale); without, in English.
 */
export function formatPeriodLabel(value, group = 'day', t) {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return value ?? '';
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  if (!t) {
    if (group === 'month') return `${MONTHS[m - 1]} ${y}`;
    const label = `${d} ${MONTHS[m - 1]}`;
    return group === 'week' ? english('Week of {{date}}', { date: label }) : label;
  }
  const day = dayjs(new Date(y, m - 1, d));
  if (group === 'month') return day.format('MMM YYYY');
  const label = day.format('D MMM');
  return group === 'week' ? t('Week of {{date}}', { date: label }) : label;
}

/** Params for the chart query: every row for time charts, the top 10 otherwise. */
export function chartParams(def, filters) {
  const chart = def.chart;
  if (!chart || !filters) return null;
  if (chart.kind === 'time' || chart.kind === 'rate') return { filters, limit: 1200 };
  return { filters, sort: chart.series[0].key, desc: true, limit: chart.kind === 'donut' ? 8 : 10 };
}

/**
 * Rows -> { categories, series: [{ name, data }] } for apexcharts. Rows with the same x are
 * added up (e.g. tax per rate within a period). Donuts keep positive values only.
 * t: the screen's translation (series names, period labels); English without it.
 * formatX: how to show an x value that isn't a period (a payment method, a status).
 */
export function chartData(def, rows = [], { group = 'day', t, formatX } = {}) {
  const chart = def.chart;
  if (!chart) return { categories: [], series: [] };
  const xKey = chart.x ?? 'label';

  if (chart.kind === 'rate') {
    const byCurrency = {};
    [...rows]
      .sort((a, b) => String(a.effective_from).localeCompare(String(b.effective_from)))
      .forEach((r) => {
        (byCurrency[r.currency] ??= []).push([
          new Date(r.effective_from).getTime(),
          Number(r.rate),
        ]);
      });
    return {
      categories: [],
      series: Object.entries(byCurrency).map(([name, data]) => ({ name, data })),
    };
  }

  const order = [];
  const sums = new Map();
  rows.forEach((r) => {
    const x = String(r[xKey] ?? '');
    if (!sums.has(x)) {
      sums.set(x, {});
      order.push(x);
    }
    const acc = sums.get(x);
    chart.series.forEach((s) => {
      acc[s.key] = (acc[s.key] ?? 0) + (Number(r[s.key]) || 0);
    });
  });

  let xs = order;
  if (chart.kind === 'donut') xs = order.filter((x) => sums.get(x)[chart.series[0].key] > 0);

  const isPeriod = chart.kind === 'time' && /^\d{4}-\d{2}-\d{2}$/.test(xs[0] ?? '');
  const round = (n) => Math.round(n * 100) / 100;
  return {
    categories: xs.map((x) => (isPeriod ? formatPeriodLabel(x, group, t) : (formatX?.(x) ?? x))),
    series: chart.series.map((s) => ({
      name: (t ?? english)(s.label),
      data: xs.map((x) => round(sums.get(x)[s.key] ?? 0)),
    })),
  };
}

/** 'sales_by_period-2026-12-01-2026-12-31' (no extension). */
export function reportFileName(def, filters) {
  const dates = filters?.from ? `-${filters.from}-${filters.to}` : '';
  return `${def.key.replace(/_/g, '-')}${dates}`;
}

/**
 * "1 Dec 2026 – 31 Dec 2026 · Location: hamra · …" for the PDF export (English: PDFs aren't
 * translated yet). names: { location, staff, … }
 */
export function describeFilters(filters, names = {}) {
  const parts = [];
  const day = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return `${d} ${MONTHS[m - 1]} ${y}`;
  };
  if (filters?.from) {
    parts.push(
      filters.from === filters.to ? day(filters.from) : `${day(filters.from)} – ${day(filters.to)}`
    );
  }
  parts.push(`Location: ${names.location ?? 'All locations'}`);
  if (names.staff) parts.push(`Staff: ${names.staff}`);
  if (names.category) parts.push(`Category: ${names.category}`);
  if (filters?.currency) parts.push(`Currency: ${filters.currency}`);
  if (filters?.days) parts.push(`${filters.days} days`);
  return parts.join(' · ');
}
