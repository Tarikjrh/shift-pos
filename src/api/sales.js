// i18n-namespace: sales
import { tKey } from 'src/locales/t-key';
import { getTillDevice } from 'src/tenant';

import { applyListParams } from './list';
import { rpc, supabase, unwrapList } from './client';

// ----------------------------------------------------------------------
// Sales management (see supabase/migrations/*_sales_management.sql).
// Refunds, voids and edits are RPCs; the list reads public.sale_list (filtered by
// sales.view_all / view_own and location access on the server).
// ----------------------------------------------------------------------

export const saleKeys = {
  all: ['sales'],
  list: (params) => ['sales', 'list', params],
  detail: (id) => ['sales', 'detail', id],
  staff: (locationId) => ['sales', 'staff', locationId ?? 'all'],
};

/** label: a translation key of the `sales` namespace (show it with t(label)). */
export const SALE_STATUSES = {
  completed: { label: tKey('Completed'), color: 'success' },
  partially_refunded: { label: tKey('Partly refunded'), color: 'warning' },
  refunded: { label: tKey('Refunded'), color: 'warning' },
  voided: { label: tKey('Voided'), color: 'error' },
};

const tillToken = () => getTillDevice()?.token ?? null;

/** True when this device is a registered till (cash refunds go through its open session). */
export const isTillDevice = () => !!tillToken();

/**
 * params.filters: { locationId?, status?, from?, to? (ISO), seller?, method?, currency?,
 *                   client?, session? }
 */
export async function fetchSales(params) {
  const { filters = {} } = params;

  let query = supabase
    .from('sale_list')
    .select(
      'id, number, status, location_id, location_name, register_name, session_id, session_number, staff_id, staff_name, client_id, client_name, client_phone, currency, item_count, total, refunded_total, net_total, revision_count, completed_at, payment_methods, payment_currencies',
      { count: 'exact' }
    );

  if (filters.locationId) query = query.eq('location_id', filters.locationId);
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.from) query = query.gte('completed_at', filters.from);
  if (filters.to) query = query.lt('completed_at', filters.to);
  if (filters.seller) query = query.contains('seller_ids', [filters.seller]);
  if (filters.method) query = query.contains('payment_methods', [filters.method]);
  if (filters.currency) query = query.contains('payment_currencies', [filters.currency]);
  if (filters.client) query = query.eq('client_id', filters.client);
  if (filters.session) query = query.eq('session_id', filters.session);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['completed_at', 'number', 'total', 'net_total', 'client_name', 'staff_name'],
      defaultSort: { field: 'completed_at', direction: 'desc' },
    })
  );
}

/** { sale, client, items, payments, change, refunds, revisions, rules, currencies } */
export const fetchSaleDetail = (saleId) => rpc('sale_detail', { p_sale_id: saleId });

/** Staff who work at a location (or anywhere): sellers to pick or filter by. */
export const fetchSaleStaffOptions = (locationId = null) =>
  rpc('sale_staff_options', { p_location_id: locationId });

/**
 * refund: { id (new uuid, kept across retries), sale_id, reason, note?,
 *           items: [{ sale_item_id, quantity, restock }],
 *           payments: [{ method, currency, amount, reference? }],
 *           approvals?: { 'sales.refund': id }, expected_total }
 * Sends this device's till token when it is a till: cash comes out of its open session
 * and restocked goods go back to its store.
 */
export const refundSale = (refund) =>
  rpc('refund_sale', { p_refund: refund, p_token: tillToken() });

export const voidSale = ({ saleId, reason, approvals = {} }) =>
  rpc('void_sale', { p_sale_id: saleId, p_reason: reason, p_approvals: approvals });

/** changes: { client_id?, note?, lines?: [{ id, staff_id }], payments?: [{ id, method, reference }] } */
export const editSale = ({ saleId, changes, reason, approvals = {} }) =>
  rpc('edit_sale', {
    p_sale_id: saleId,
    p_changes: changes,
    p_reason: reason,
    p_approvals: approvals,
  });
