import { supabase, unwrapList } from './client';

// ----------------------------------------------------------------------

export const auditKeys = {
  all: ['audit'],
  record: (table, id, page) => ['audit', 'record', table, id, page],
};

/**
 * Change history of one record, newest first (requires 'audit.view').
 * Used by the History tab on every detail page.
 */
export async function fetchRecordHistory({ table, id, page = 0, pageSize = 25 }) {
  const from = page * pageSize;

  return unwrapList(
    await supabase
      .from('audit_log')
      .select(
        'id, created_at, action, changed_fields, old_data, new_data, actor_id, staff_id, actor_role, device_id, location_id, via',
        { count: 'exact' }
      )
      .eq('table_name', table)
      .eq('record_id', id)
      .order('created_at', { ascending: false })
      .range(from, from + pageSize - 1)
  );
}
