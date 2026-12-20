import { applyListParams } from './list';
import { supabase, unwrapList } from './client';

// ----------------------------------------------------------------------

export const signInKeys = {
  all: ['sign-ins'],
  list: (params) => ['sign-ins', 'list', params],
};

/**
 * Server-side sign-in log (needs audit.view, or returns only your own).
 * params.filters: { outcome?, method?, staff? }
 */
export async function fetchSignIns(params) {
  let query = supabase
    .from('sign_ins')
    .select(
      'id, created_at, method, outcome, detail, staff:staff(id, display_name, color), register:registers(name), location:locations(name)',
      { count: 'exact' }
    );

  if (params.filters?.outcome) query = query.eq('outcome', params.filters.outcome);
  if (params.filters?.method) query = query.eq('method', params.filters.method);
  if (params.filters?.staff) query = query.eq('staff_id', params.filters.staff);

  return unwrapList(
    await applyListParams(query, {
      params,
      sortable: ['created_at'],
      defaultSort: { field: 'created_at', direction: 'desc' },
    })
  );
}
