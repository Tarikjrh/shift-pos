// ----------------------------------------------------------------------

/**
 * Server-side list helpers: every list paginates, sorts and searches in the
 * database (PLAN.md §14). Used with hooks/use-server-table.js.
 *
 * params: { page, pageSize, sort: { field, direction }, q, filters }
 */

/** Quotes a value for a PostgREST `or=(...)` filter (commas/parens would break it). */
export function quoteFilterValue(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** `name.ilike."%q%",email.ilike."%q%"` for a search box over several columns. */
export function searchFilter(columns, q) {
  const term = q.trim();
  if (!term) return null;
  const pattern = quoteFilterValue(`%${term.replace(/[%_]/g, (c) => `\\${c}`)}%`);
  return columns.map((column) => `${column}.ilike.${pattern}`).join(',');
}

/**
 * Applies search, sort and range to a Supabase query built with { count: 'exact' }.
 * Only columns listed in `sortable` can be sorted on (anything else falls back to `defaultSort`).
 */
export function applyListParams(query, { params, searchColumns = [], sortable = [], defaultSort }) {
  const { page = 0, pageSize = 25, q = '', sort } = params;

  const filter = searchColumns.length ? searchFilter(searchColumns, q) : null;
  let next = filter ? query.or(filter) : query;

  const useSort = sort?.field && sortable.includes(sort.field) ? sort : defaultSort;
  if (useSort?.field) {
    next = next.order(useSort.field, {
      ascending: useSort.direction !== 'desc',
      nullsFirst: false,
    });
  }
  // stable order across pages
  next = next.order('id');

  const from = page * pageSize;
  return next.range(from, from + pageSize - 1);
}
