// i18n-namespace: staff
import { tKey } from 'src/locales/t-key';

import { applyListParams } from './list';
import { activeOnly, softDelete } from './records';
import { rpc, unwrap, supabase, unwrapList } from './client';

// ----------------------------------------------------------------------
// Staff time, commissions and payroll (see supabase/migrations/*_staff_payroll.sql).
// Time entries, adjustments and payroll runs change only through RPCs; commission rules and
// pay setups are plain table writes (payroll.run). Lists read views filtered on the server.
// ----------------------------------------------------------------------

export const timeKeys = {
  all: ['time'],
  list: (params) => ['time', 'list', params],
  sheet: (params) => ['time', 'sheet', params],
};

export const commissionKeys = {
  all: ['commissions'],
  list: (params) => ['commissions', 'list', params],
  summary: (params) => ['commissions', 'summary', params],
  rules: (params) => ['commissions', 'rules', params],
  statement: (params) => ['commissions', 'statement', params],
};

export const payrollKeys = {
  all: ['payroll'],
  runs: (params) => ['payroll', 'runs', params],
  run: (id) => ['payroll', 'run', id],
  adjustments: (params) => ['payroll', 'adjustments', params],
  pay: (staffId) => ['payroll', 'pay', staffId],
  staffOptions: ['payroll', 'staff-options'],
};

export const TIME_STATUSES = {
  open: { label: tKey('Clocked in'), color: 'success' },
  break: { label: tKey('On a break'), color: 'warning' },
  closed: { label: tKey('Closed'), color: 'default' },
};

export const COMMISSION_KINDS = {
  sale: tKey('Sale'),
  refund: tKey('Refund'),
  void: tKey('Void'),
  reassign_out: tKey('Seller changed (out)'),
  reassign_in: tKey('Seller changed (in)'),
};

export const RULE_SCOPES = {
  product: tKey('Product or service'),
  category: tKey('Category'),
  staff: tKey('Staff member (default)'),
  default: tKey('Everyone (business default)'),
};

export const PAY_TYPES = {
  none: tKey('No base pay (commission only)'),
  salary: tKey('Monthly salary'),
  hourly: tKey('Hourly'),
};

export const ADJUSTMENT_KINDS = {
  bonus: { label: tKey('Bonus'), color: 'success' },
  deduction: { label: tKey('Deduction'), color: 'error' },
  advance: { label: tKey('Advance'), color: 'warning' },
};

export const PAYROLL_STATUSES = {
  draft: { label: tKey('Draft'), color: 'default' },
  approved: { label: tKey('Approved'), color: 'info' },
  paid: { label: tKey('Paid'), color: 'success' },
};

// Time -----------------------------------------------------------------

/** params.filters: { from?, to? (ISO), locationId?, staffId?, status? } */
export async function fetchTimeEntries(params) {
  const { filters = {} } = params;
  let query = supabase
    .from('time_entry_list')
    .select(
      'id, staff_id, staff_name, staff_color, location_id, location_name, register_name, clock_in, clock_out, work_date, breaks, status, worked_minutes, break_minutes, source, note, corrected_at, correction_reason, corrected_by_name, payroll_number',
      { count: 'exact' }
    );
  if (filters.from) query = query.gte('clock_in', filters.from);
  if (filters.to) query = query.lt('clock_in', filters.to);
  if (filters.locationId) query = query.eq('location_id', filters.locationId);
  if (filters.staffId) query = query.eq('staff_id', filters.staffId);
  if (filters.status) query = query.eq('status', filters.status);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['clock_in', 'staff_name', 'worked_minutes', 'location_name'],
      defaultSort: { field: 'clock_in', direction: 'desc' },
    })
  );
}

/** { from, to, rule, staff: [{ staff_id, name, days, total_minutes, regular, overtime, open_entries }] } */
export const fetchTimesheet = ({ from, to, locationId = null, staffId = null }) =>
  rpc('timesheet', { p_from: from, p_to: to, p_location_id: locationId, p_staff_id: staffId });

/** entry: { id?, staff_id, location_id, clock_in, clock_out, breaks: [{start, end}], note } */
export const saveTimeEntry = (entry, reason) =>
  rpc('save_time_entry', { p_entry: entry, p_reason: reason });

export const deleteTimeEntry = (id, reason) =>
  rpc('delete_time_entry', { p_id: id, p_reason: reason });

/**
 * The time clock at a till (no session needed). action: null (status), in, out, break_start,
 * break_end. Returns { ok, message, status: out|in|break, entry, today_minutes, staff }.
 */
export const tillTimeClock = ({ token, staffId, pin, action = null }) =>
  rpc('till_time_clock', { p_token: token, p_staff_id: staffId, p_pin: pin, p_action: action });

// Commissions ------------------------------------------------------------

const ENTRY_COLUMNS =
  'id, earned_at, kind, staff_id, staff_name, sale_id, sale_number, item_name, refund_number, location_id, location_name, quantity, base_amount, rule_scope, rate_type, rate, amount, currency, payroll_run_id, payroll_number, payroll_status';

/** params.filters: { from?, to?, locationId?, staffId?, kind?, unpaid? } */
export async function fetchCommissionEntries(params) {
  const { filters = {} } = params;
  let query = supabase.from('commission_entry_list').select(ENTRY_COLUMNS, { count: 'exact' });
  if (filters.from) query = query.gte('earned_at', filters.from);
  if (filters.to) query = query.lt('earned_at', filters.to);
  if (filters.locationId) query = query.eq('location_id', filters.locationId);
  if (filters.staffId) query = query.eq('staff_id', filters.staffId);
  if (filters.kind) query = query.eq('kind', filters.kind);
  if (filters.unpaid) query = query.or('payroll_status.is.null,payroll_status.neq.paid');

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['earned_at', 'staff_name', 'amount', 'sale_number'],
      defaultSort: { field: 'earned_at', direction: 'desc' },
    })
  );
}

/** Every entry of one person in a period, for a statement (capped at 5,000 lines). */
export async function fetchCommissionStatement({ staffId, from, to }) {
  let query = supabase
    .from('commission_entry_list')
    .select(ENTRY_COLUMNS)
    .eq('staff_id', staffId)
    .order('earned_at')
    .order('id')
    .range(0, 4999);
  if (from) query = query.gte('earned_at', from);
  if (to) query = query.lt('earned_at', to);
  return unwrap(await query);
}

/** [{ staff_id, staff_name, lines, sales, earned, reversed, net, unpaid }] */
export const fetchCommissionSummary = ({ from = null, to = null, locationId = null } = {}) =>
  rpc('commission_summary', { p_from: from, p_to: to, p_location_id: locationId });

/** params.filters: { scope? } */
export async function fetchCommissionRules(params) {
  const { filters = {} } = params;
  let query = supabase.from('commission_rule_list').select('*', { count: 'exact' });
  if (filters.scope) query = query.eq('scope', filters.scope);
  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['scope_order', 'rate', 'updated_at'],
      defaultSort: { field: 'scope_order', direction: 'asc' },
    })
  );
}

const RULE_FIELDS = ['scope', 'product_id', 'category_id', 'staff_id', 'rate_type', 'rate', 'note'];

export async function saveCommissionRule({ id, ...rule }) {
  const row = Object.fromEntries(RULE_FIELDS.map((k) => [k, rule[k] ?? null]));
  const query = id
    ? supabase.from('commission_rules').update(row).eq('id', id)
    : supabase.from('commission_rules').insert(row);
  return unwrap(await query.select('id').single());
}

export const deleteCommissionRule = (id) => softDelete('commission_rules', id);

/** A staff member's default commission rule, or null. */
export async function fetchStaffCommissionRule(staffId) {
  return unwrap(
    await activeOnly(
      supabase.from('commission_rules').select('*').eq('scope', 'staff').eq('staff_id', staffId)
    ).maybeSingle()
  );
}

// Pay setup --------------------------------------------------------------

export async function fetchStaffPay(staffId) {
  return unwrap(
    await activeOnly(supabase.from('staff_pay').select('*').eq('staff_id', staffId)).maybeSingle()
  );
}

/**
 * Saves a pay setup and the person's default commission (commission: null removes it).
 * pay: { id?, staff_id, pay_type, salary, hourly_rate, overtime_rate, pay_split, note }
 * commission: { id?, rate_type, rate } | null; existingRuleId: the rule to remove when null
 */
export async function saveStaffPay({ pay, commission, existingRuleId }) {
  const row = {
    staff_id: pay.staff_id,
    pay_type: pay.pay_type,
    salary: pay.salary,
    hourly_rate: pay.hourly_rate,
    overtime_rate: pay.overtime_rate,
    pay_split: pay.pay_split ?? [],
    note: pay.note || null,
  };
  const query = pay.id
    ? supabase.from('staff_pay').update(row).eq('id', pay.id)
    : supabase.from('staff_pay').insert(row);
  unwrap(await query.select('id').single());

  if (commission) {
    await saveCommissionRule({
      id: existingRuleId ?? undefined,
      scope: 'staff',
      staff_id: pay.staff_id,
      rate_type: commission.rate_type,
      rate: commission.rate,
    });
  } else if (existingRuleId) {
    await deleteCommissionRule(existingRuleId);
  }
}

// Payroll runs -------------------------------------------------------------

/** params.filters: { status? } */
export async function fetchPayrollRuns(params) {
  const { filters = {} } = params;
  let query = activeOnly(
    supabase
      .from('payroll_runs')
      .select(
        'id, number, period_start, period_end, status, currency, staff_count, gross_total, net_total, totals, calculated_at, approved_at, paid_at, note',
        { count: 'exact' }
      )
  );
  if (filters.status) query = query.eq('status', filters.status);
  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['number', 'note'],
      sortable: ['period_start', 'number', 'net_total'],
      defaultSort: { field: 'period_start', direction: 'desc' },
    })
  );
}

/** { run, lines, warnings: { open_shifts, no_pay_setup }, business, currencies } */
export const fetchPayrollRun = (id) => rpc('payroll_run_detail', { p_run_id: id });

export const createPayrollRun = ({ start, end, note }) =>
  rpc('create_payroll_run', { p_period_start: start, p_period_end: end, p_note: note || null });

export const recalculatePayrollRun = (id) => rpc('recalculate_payroll_run', { p_run_id: id });

/** changes: { base_pay?: number | null, note? } */
export const updatePayrollLine = (lineId, changes) =>
  rpc('update_payroll_line', { p_line_id: lineId, p_changes: changes });

export const approvePayrollRun = (id) => rpc('approve_payroll_run', { p_run_id: id });
export const reopenPayrollRun = (id) => rpc('reopen_payroll_run', { p_run_id: id });
export const markPayrollRunPaid = (id) => rpc('mark_payroll_run_paid', { p_run_id: id });
export const deletePayrollRun = (id) => rpc('delete_payroll_run', { p_run_id: id });

// Adjustments -------------------------------------------------------------

/** params.filters: { staffId?, kind?, waiting? (not in a run yet) } */
export async function fetchPayAdjustments(params) {
  const { filters = {} } = params;
  let query = supabase.from('pay_adjustment_list').select('*', { count: 'exact' });
  if (filters.staffId) query = query.eq('staff_id', filters.staffId);
  if (filters.kind) query = query.eq('kind', filters.kind);
  if (filters.waiting) query = query.is('payroll_run_id', null);
  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['effective_on', 'staff_name', 'amount_base'],
      defaultSort: { field: 'effective_on', direction: 'desc' },
    })
  );
}

/** adjustment: { id?, staff_id, kind, effective_on, currency, amount, note } */
export const savePayAdjustment = (adjustment) => rpc('save_pay_adjustment', { p: adjustment });

export const deletePayAdjustment = (id) => rpc('delete_pay_adjustment', { p_id: id });

// Staff to pick or filter by ------------------------------------------------

/** Staff (not deleted) for pickers: { id, display_name, status, color, all_locations, location_ids }. */
export async function fetchStaffOptions() {
  return unwrap(
    await activeOnly(
      supabase
        .from('staff')
        .select('id, display_name, status, color, all_locations, location_ids')
        .order('status')
        .order('display_name')
    )
  );
}
