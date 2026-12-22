import { getTillDevice } from 'src/tenant';

import { activeOnly } from './records';
import { applyListParams } from './list';
import { rpc, unwrap, supabase, unwrapList } from './client';

const tillToken = () => getTillDevice()?.token ?? null;

// ----------------------------------------------------------------------
// Expenses (phase 9b). Money moves only through the RPCs: save_expense, pay_expense,
// void_expense, till_pay_expense; categories and recurring expenses are plain table writes.
// ----------------------------------------------------------------------

export const expenseKeys = {
  all: ['expenses'],
  list: (params) => ['expenses', 'list', params],
  detail: (id) => ['expenses', 'detail', id],
  categories: ['expenses', 'categories'],
  recurring: (params) => ['expenses', 'recurring', params],
  receiptUrl: (path) => ['expenses', 'receipt-url', path],
  tillUnpaid: ['expenses', 'till-unpaid'],
  summary: (locationId) => ['expenses', 'summary', locationId ?? 'all'],
};

const EXPENSE_FIELDS =
  'id, number, status, overdue, spent_on, due_on, location_id, location_name, category_id, category_name, category_parent_id, payee, supplier_id, description, reference, note, currency, amount, exchange_rate, base_amount, paid_on, paid_at, paid_method, paid_currency, paid_amount, paid_rate, paid_reference, paid_by_name, register_session_id, session_number, register_name, paid_approved_by_name, voided_at, voided_by_name, void_reason, receipts, receipt_count, recurring_id, recurring_name, recorded_by_name, created_at';

/**
 * filters: { from, to (dates, `to` excluded), location: id | 'none' (whole business) | null,
 *            categoryIds: [], status: unpaid | overdue | paid | void, currency, recurringId }
 */
export async function fetchExpenses(params) {
  const { filters = {} } = params;
  let query = supabase.from('expense_list').select(EXPENSE_FIELDS, { count: 'exact' });

  if (filters.from) query = query.gte('spent_on', filters.from);
  if (filters.to) query = query.lt('spent_on', filters.to);
  if (filters.location === 'none') query = query.is('location_id', null);
  else if (filters.location) query = query.eq('location_id', filters.location);
  if (filters.categoryIds?.length) query = query.in('category_id', filters.categoryIds);
  if (filters.status === 'overdue') query = query.eq('overdue', true);
  else if (filters.status) query = query.eq('status', filters.status);
  if (filters.currency) query = query.eq('currency', filters.currency);
  if (filters.recurringId) query = query.eq('recurring_id', filters.recurringId);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['spent_on', 'due_on', 'number', 'base_amount', 'payee', 'created_at'],
      defaultSort: { field: 'spent_on', direction: 'desc' },
    })
  );
}

export async function fetchExpense(id) {
  return unwrap(
    await supabase.from('expense_list').select(EXPENSE_FIELDS).eq('id', id).maybeSingle()
  );
}

/**
 * expense: { id?, location_id, category_id, payee, supplier_id?, description?, reference?, note?,
 *            spent_on, due_on?, currency, amount, exchange_rate?, paid?: payment } -> { id, number, status }
 */
export const saveExpense = (expense) => rpc('save_expense', { p_expense: expense });

/** payment: { method, paid_on?, currency?, amount?, reference? } */
export const payExpense = (id, payment) => rpc('pay_expense', { p_id: id, p_payment: payment });

/** -> { id, number, status, cash_back: { currency, amount } | null } */
export const voidExpense = (id, reason) => rpc('void_expense', { p_id: id, p_reason: reason });

/** The dashboard card: { currency, this_month, last_month, unpaid, overdue, top_categories } */
export const fetchExpenseSummary = (locationId = null) =>
  rpc('expense_summary', { p_location_id: locationId });

/** Creates the recurring expenses that are due (the database does this hourly too). */
export const runRecurringExpenses = () => rpc('run_recurring_expenses');

// ----------------------------------------------------------------------
// Receipts (private bucket expense-receipts, <expense id>/<file>)
// ----------------------------------------------------------------------

export const RECEIPT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/heic',
  'application/pdf',
];
export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;

export async function uploadExpenseReceipt(path, file) {
  unwrap(
    await supabase.storage
      .from('expense-receipts')
      .upload(path, file, { cacheControl: '3600', upsert: false, contentType: file.type })
  );
  return path;
}

/** receipts: [{ path, name, type, size }] -> the list as saved */
export const setExpenseReceipts = (id, receipts) =>
  rpc('set_expense_receipts', { p_id: id, p_receipts: receipts });

/** A link to view a receipt for 10 minutes. */
export async function expenseReceiptUrl(path) {
  const { signedUrl } = unwrap(
    await supabase.storage.from('expense-receipts').createSignedUrl(path, 600)
  );
  return signedUrl;
}

// ----------------------------------------------------------------------
// Categories (a tree, loaded whole)
// ----------------------------------------------------------------------

export async function fetchExpenseCategories() {
  return unwrap(
    await activeOnly(
      supabase.from('expense_categories').select('id, parent_id, name, color, sort, is_active')
    )
      .order('sort')
      .order('name')
  );
}

const categoryRow = (v) => ({
  name: v.name.trim(),
  parent_id: v.parent_id || null,
  sort: Number(v.sort) || 0,
  is_active: v.is_active ?? true,
});

export async function saveExpenseCategory({ id, ...values }) {
  const query = id
    ? supabase.from('expense_categories').update(categoryRow(values)).eq('id', id)
    : supabase.from('expense_categories').insert(categoryRow(values));
  return unwrap(await query.select('id').single());
}

// ----------------------------------------------------------------------
// Recurring expenses
// ----------------------------------------------------------------------

const RECURRING_FIELDS =
  'id, name, location_id, location_name, category_id, category_name, payee, supplier_id, description, currency, amount, every, unit, next_on, ends_on, due_days, is_active, finished, last_created_on, created_count, created_at';

/** filters: { location: id | 'none' | null, status: active | stopped } */
export async function fetchRecurringExpenses(params) {
  const { filters = {} } = params;
  let query = supabase.from('recurring_expense_list').select(RECURRING_FIELDS, { count: 'exact' });
  if (filters.location === 'none') query = query.is('location_id', null);
  else if (filters.location) query = query.eq('location_id', filters.location);
  if (filters.status === 'active') query = query.eq('is_active', true).eq('finished', false);
  if (filters.status === 'stopped') query = query.or('is_active.eq.false,finished.eq.true');

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['name', 'next_on', 'amount', 'payee', 'created_at'],
      defaultSort: { field: 'next_on', direction: 'asc' },
    })
  );
}

const recurringRow = (v) => ({
  name: v.name.trim(),
  location_id: v.location_id || null,
  category_id: v.category_id,
  payee: v.payee.trim(),
  supplier_id: v.supplier_id || null,
  description: v.description?.trim() || null,
  currency: v.currency,
  amount: Number(v.amount),
  every: Number(v.every),
  unit: v.unit,
  next_on: v.next_on,
  ends_on: v.ends_on || null,
  due_days: Number(v.due_days) || 0,
  is_active: v.is_active ?? true,
});

export async function saveRecurringExpense({ id, ...values }) {
  const query = id
    ? supabase.from('recurring_expenses').update(recurringRow(values)).eq('id', id)
    : supabase.from('recurring_expenses').insert(recurringRow(values));
  return unwrap(await query.select('id').single());
}

export async function setRecurringExpenseActive(id, isActive) {
  return unwrap(
    await supabase
      .from('recurring_expenses')
      .update({ is_active: isActive })
      .eq('id', id)
      .select('id')
      .single()
  );
}

// ----------------------------------------------------------------------
// The till's drawer
// ----------------------------------------------------------------------

/** Unpaid expenses this till may pay (for people who see expenses). */
export const fetchTillUnpaidExpenses = () => rpc('till_unpaid_expenses', { p_token: tillToken() });

/**
 * expense: an unpaid one { id, currency?, amount? } or a new one { category_id, payee, description?,
 * reference?, currency, amount }. approvals: { 'expenses.manage': approval id } -> { expense, report }
 */
export const tillPayExpense = (expense, approvals = {}) =>
  rpc('till_pay_expense', { p_token: tillToken(), p_expense: expense, p_approvals: approvals });
