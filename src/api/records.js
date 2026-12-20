import { unwrap, supabase } from './client';

// ----------------------------------------------------------------------

/**
 * Helpers shared by every table that has standard features
 * (see supabase/migrations/*_foundation.sql).
 *
 * Nothing is hard-deleted: "delete" sets deleted_at. The database stamps
 * deleted_at/deleted_by itself and checks the '<module>.delete' permission.
 */

/** Hide soft-deleted rows. Apply to every list/detail query unless showing the bin. */
export function activeOnly(query) {
  return query.is('deleted_at', null);
}

export async function softDelete(table, id) {
  return unwrap(
    await supabase
      .from(table)
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id)
      .select('id, deleted_at, deleted_by')
      .single()
  );
}

export async function restoreRecord(table, id) {
  return unwrap(
    await supabase
      .from(table)
      .update({ deleted_at: null })
      .eq('id', id)
      .select('id, deleted_at')
      .single()
  );
}
