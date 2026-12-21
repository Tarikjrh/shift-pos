import { applyListParams } from './list';
import { supabase, unwrapList } from './client';

// ----------------------------------------------------------------------

export const appErrorKeys = {
  all: ['app-errors'],
  list: (params) => ['app-errors', 'list', params],
};

/**
 * Unexpected errors the app reported (Settings > App errors; needs audit.view).
 * params.filters: { source?, period? ('day' | 'week' | 'month') }
 */
export async function fetchAppErrors(params) {
  let query = supabase
    .from('app_error_list')
    .select(
      'id, fingerprint, source, kind, message, stack, route, release, user_agent, context, staff_name, device_id, location_name, occurrences, first_seen_at, last_seen_at',
      { count: 'exact' }
    );

  if (params.filters?.source) query = query.eq('source', params.filters.source);
  const days = { day: 1, week: 7, month: 30 }[params.filters?.period];
  if (days) {
    query = query.gte('last_seen_at', new Date(Date.now() - days * 24 * 3600 * 1000).toISOString());
  }

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['last_seen_at', 'first_seen_at', 'occurrences'],
      defaultSort: { field: 'last_seen_at', direction: 'desc' },
    })
  );
}
