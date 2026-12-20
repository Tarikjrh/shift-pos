import { quoteFilterValue } from './list';
import { supabase, unwrapList } from './client';

// ----------------------------------------------------------------------

export const auditKeys = {
  all: ['audit'],
  record: (table, id, related, page) => ['audit', 'record', table, id, related, page],
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_NAME = /^[a-z_][a-z0-9_]*$/;

/**
 * PostgREST `or` filter for one record plus related records, e.g. a product's
 * variants (audit rows whose new_data->>product_id is the product):
 *   related: [{ table: 'product_variants', column: 'product_id', values: [productId] }]
 */
export function historyFilter({ table, id, related = [] }) {
  if (!SAFE_NAME.test(table) || !UUID.test(id)) throw new Error('Invalid history target');

  const parts = [`and(table_name.eq.${table},record_id.eq.${id})`];
  related.forEach((r) => {
    const values = (r.values ?? []).filter((v) => UUID.test(v));
    if (!values.length || !SAFE_NAME.test(r.table) || !SAFE_NAME.test(r.column)) return;
    parts.push(
      `and(table_name.eq.${r.table},new_data->>${r.column}.in.(${values.map(quoteFilterValue).join(',')}))`
    );
  });
  return parts.join(',');
}

/**
 * Change history of a record (and optionally its related records), newest first.
 * Needs 'audit.view'. Used by <RecordHistory> on detail pages and in History dialogs.
 */
export async function fetchRecordHistory({ table, id, related = [], page = 0, pageSize = 25 }) {
  const from = page * pageSize;

  return unwrapList(
    await supabase
      .from('audit_log')
      .select(
        'id, created_at, table_name, record_id, action, changed_fields, old_data, new_data, actor_id, staff_id, actor_role, device_id, location_id, via',
        { count: 'exact' }
      )
      .or(historyFilter({ table, id, related }))
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + pageSize - 1)
  );
}
