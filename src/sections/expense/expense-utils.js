// i18n-namespace: expenses
import { tKey } from 'src/locales/t-key';

// ----------------------------------------------------------------------
// Pure helpers for the expense screens (unit-tested in expense-utils.test.js).
// Labels are translation keys: show them with t(label).
// ----------------------------------------------------------------------

export const EXPENSE_STATUSES = {
  unpaid: { label: tKey('Unpaid'), color: 'warning' },
  overdue: { label: tKey('Overdue'), color: 'error' },
  paid: { label: tKey('Paid'), color: 'success' },
  void: { label: tKey('Voided'), color: 'default' },
};

/** The status to show: an unpaid expense past its due date is overdue. */
export const displayStatus = (row) =>
  row?.status === 'unpaid' && row.overdue ? 'overdue' : row?.status;

export const EXPENSE_METHODS = {
  cash: tKey('Cash'),
  card: tKey('Card'),
  transfer: tKey('Bank transfer'),
  cheque: tKey('Cheque'),
  other: tKey('Other'),
};

export const EXPENSE_PERIODS = {
  this_month: tKey('This month'),
  last_month: tKey('Last month'),
  last30: tKey('Last 30 days'),
  this_year: tKey('This year'),
  last_year: tKey('Last year'),
};

export const REPEAT_UNITS = {
  week: tKey('Weeks'),
  month: tKey('Months'),
};

// The categories a new business starts with (supabase/migrations/*_expenses.sql), shown in the
// person's language with t(name) as long as nobody renamed them.
export const SEEDED_CATEGORY_NAMES = [
  tKey('Rent'),
  tKey('Utilities'),
  tKey('Electricity'),
  tKey('Generator'),
  tKey('Water'),
  tKey('Internet & phone'),
  tKey('Supplies'),
  tKey('Maintenance'),
  tKey('Marketing'),
  tKey('Fees'),
  tKey('Bank fees'),
  tKey('Government fees'),
  tKey('Transport'),
  tKey('Other'),
];

const pad = (n) => String(n).padStart(2, '0');

/** YYYY-MM-DD of a local date. */
export const toDateString = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** { from, to } dates (YYYY-MM-DD, `to` excluded) for a period key, or null. */
export function periodDates(key, now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  const today = new Date(y, m, now.getDate());
  const range = {
    this_month: [new Date(y, m, 1), new Date(y, m + 1, 1)],
    last_month: [new Date(y, m - 1, 1), new Date(y, m, 1)],
    last30: [new Date(y, m, now.getDate() - 29), new Date(y, m, now.getDate() + 1)],
    this_year: [new Date(y, 0, 1), new Date(y + 1, 0, 1)],
    last_year: [new Date(y - 1, 0, 1), new Date(y, 0, 1)],
  }[key];
  if (!range) return null;
  return { from: toDateString(range[0]), to: toDateString(range[1] ?? today) };
}

/**
 * Flat category rows -> tree order with depth, path ("Utilities › Generator") and path_ids
 * (the category and its parents). Siblings by sort, then name. Rows whose parent is missing
 * sit at the top.
 */
export function buildCategoryTree(rows = [], label = (name) => name) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const children = new Map();
  rows.forEach((r) => {
    const parent = r.parent_id && byId.has(r.parent_id) ? r.parent_id : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(r);
  });
  const order = (a, b) =>
    (a.sort ?? 0) - (b.sort ?? 0) || String(a.name).localeCompare(String(b.name));

  const out = [];
  const walk = (parentId, depth, path, pathIds) => {
    (children.get(parentId) ?? []).sort(order).forEach((r) => {
      if (pathIds.includes(r.id)) return; // a loop: never shown twice
      const ids = [...pathIds, r.id];
      const names = [...path, label(r.name)];
      out.push({ ...r, depth, path: names.join(' › '), path_ids: ids });
      walk(r.id, depth + 1, names, ids);
    });
  };
  walk(null, 0, [], []);
  return out;
}

/** A category and all its subcategories (ids), for "in this category" filters. */
export function categoryWithDescendants(tree, id) {
  if (!id) return [];
  return tree.filter((c) => c.path_ids.includes(id)).map((c) => c.id);
}

/**
 * The amount to pay in another currency at today's rates (rates: units per 1 base unit),
 * rounded to that currency's decimals. Null when a rate is missing.
 */
export function convertAmount(amount, from, to) {
  if (!from?.rate || !to?.rate || !(Number(amount) > 0)) return null;
  if (from.code === to.code) return Number(amount);
  const factor = 10 ** (to.decimals ?? 2);
  return Math.round(((Number(amount) / from.rate) * to.rate + Number.EPSILON) * factor) / factor;
}

/** The base amount of an amount at a rate (units per 1 base unit). */
export function toBase(amount, rate, decimals = 2) {
  if (!(Number(amount) > 0) || !(Number(rate) > 0)) return null;
  const factor = 10 ** decimals;
  return Math.round((Number(amount) / Number(rate) + Number.EPSILON) * factor) / factor;
}

/** Storage path of a new receipt file: <expense id>/<random>.<ext>. */
export function receiptPath(expenseId, fileName, random = crypto.randomUUID()) {
  const ext = (String(fileName).split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return `${expenseId}/${random}${ext && ext !== String(fileName).toLowerCase() ? `.${ext}` : ''}`;
}
