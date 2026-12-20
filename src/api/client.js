import { supabase } from 'src/lib/supabase';

import { toApiError } from './errors';

// ----------------------------------------------------------------------

export { supabase };

/**
 * Turns a Supabase response into data, or throws an ApiError.
 * Usage: const product = unwrap(await supabase.from('products').select().eq('id', id).single());
 */
export function unwrap({ data, error }) {
  if (error) throw toApiError(error);
  return data;
}

/**
 * For paginated lists queried with `{ count: 'exact' }`.
 * Returns { rows, total } for server-side data grids.
 */
export function unwrapList({ data, error, count }) {
  if (error) throw toApiError(error);
  return { rows: data ?? [], total: count ?? 0 };
}

/** Calls a Postgres function (RPC) and unwraps the result. */
export async function rpc(fn, args) {
  return unwrap(await supabase.rpc(fn, args));
}
