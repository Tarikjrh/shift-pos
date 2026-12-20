import { unwrap, supabase } from './client';
import { activeOnly, softDelete } from './records';

// ----------------------------------------------------------------------

export const locationKeys = {
  all: ['locations'],
  list: ['locations', 'list'],
};

export const LOCATION_FIELDS =
  'id, name, code, type, phone, address, is_active, receipt_header, receipt_footer, allow_negative_stock';

/**
 * Locations the user can see (RLS limits to their assigned ones).
 * A business has a handful of locations, so this list is loaded whole;
 * long lists use the server-side table pattern (phase 2).
 */
export async function fetchLocations() {
  return unwrap(await activeOnly(supabase.from('locations').select(LOCATION_FIELDS)).order('name'));
}

export async function createLocation(values) {
  return unwrap(await supabase.from('locations').insert(values).select(LOCATION_FIELDS).single());
}

export async function updateLocation({ id, ...patch }) {
  return unwrap(
    await supabase.from('locations').update(patch).eq('id', id).select(LOCATION_FIELDS).single()
  );
}

export const deleteLocation = (id) => softDelete('locations', id);
