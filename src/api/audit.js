import { rpc } from './client';

// ----------------------------------------------------------------------

export const auditKeys = {
  all: ['audit'],
  record: (table, id, related, page) => ['audit', 'record', table, id, related, page],
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_NAME = /^[a-z_][a-z0-9_]*$/;

/**
 * Arguments of record_history() for one record plus related records, e.g. a product's
 * variants (rows of product_variants whose product_id is the product):
 *   related: [{ table: 'product_variants', column: 'product_id', values: [productId] }]
 * Invalid names or ids are dropped (the record itself must be valid).
 */
export function historyArgs({ table, id, related = [], page = 0, pageSize = 25 }) {
  if (!SAFE_NAME.test(table) || !UUID.test(id)) throw new Error('Invalid history target');

  const rel = related
    .map((r) => ({ ...r, values: (r.values ?? []).filter((v) => UUID.test(v)) }))
    .filter((r) => r.values.length && SAFE_NAME.test(r.table) && SAFE_NAME.test(r.column))
    .map(({ table: t, column, values }) => ({ table: t, column, values }));

  return {
    p_table: table,
    p_id: id,
    p_related: rel,
    p_offset: page * pageSize,
    p_limit: pageSize,
  };
}

/**
 * Change history of a record (and optionally its related records), newest first.
 * Needs 'audit.view'; rows follow the rules of the table they came from (no pay history
 * without payroll rights, no cost changes without cost rights, only your stores).
 * Used by <RecordHistory> on detail pages and in History dialogs.
 */
export async function fetchRecordHistory(args) {
  const result = await rpc('record_history', historyArgs(args));
  return { rows: result?.rows ?? [], total: result?.total ?? 0 };
}
