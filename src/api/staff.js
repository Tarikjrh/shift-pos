import { applyListParams } from './list';
import { activeOnly, softDelete } from './records';
import { rpc, unwrap, supabase, unwrapList } from './client';

// ----------------------------------------------------------------------

export const staffKeys = {
  all: ['staff'],
  list: (params) => ['staff', 'list', params],
  names: (userIds) => ['staff', 'names', userIds],
  me: ['staff', 'me'],
};

const STAFF_FIELDS =
  'id, user_id, first_name, last_name, display_name, email, phone, role_id, status, all_locations, location_ids, default_location_id, language, color, notes, pin_set_at, created_at, role:roles(id, key, name, permissions)';

/**
 * Server-side staff list.
 * params.filters: { status?: 'active'|'inactive', role?: uuid }
 */
export async function fetchStaffList(params) {
  let query = activeOnly(supabase.from('staff').select(STAFF_FIELDS, { count: 'exact' }));

  if (params.filters?.status) query = query.eq('status', params.filters.status);
  if (params.filters?.role) query = query.eq('role_id', params.filters.role);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['display_name', 'email', 'phone'],
      sortable: ['display_name', 'status', 'created_at'],
      defaultSort: { field: 'display_name', direction: 'asc' },
    })
  );
}

/** The signed-in person's own staff record (null if they're not staff). */
export async function fetchMyStaff(userId) {
  if (!userId) return null;
  return unwrap(
    await activeOnly(supabase.from('staff').select(STAFF_FIELDS))
      .eq('user_id', userId)
      .maybeSingle()
  );
}

const toRow = (values) => ({
  first_name: values.first_name,
  last_name: values.last_name ?? '',
  email: values.email || null,
  phone: values.phone || null,
  role_id: values.role_id,
  status: values.status ?? 'active',
  all_locations: values.all_locations ?? false,
  location_ids: values.all_locations ? [] : (values.location_ids ?? []),
  default_location_id: values.default_location_id || null,
  language: values.language || null,
  color: values.color || null,
  notes: values.notes || null,
});

export async function createStaff(values) {
  return unwrap(await supabase.from('staff').insert(toRow(values)).select(STAFF_FIELDS).single());
}

export async function updateStaff({ id, ...values }) {
  return unwrap(
    await supabase.from('staff').update(toRow(values)).eq('id', id).select(STAFF_FIELDS).single()
  );
}

export const deleteStaff = (id) => softDelete('staff', id);

/** Sets a 4-6 digit PIN (your own, or anyone's with staff.manage). */
export async function setStaffPin({ staffId, pin }) {
  return rpc('set_staff_pin', { p_staff_id: staffId, p_pin: pin });
}

/**
 * Display names for login ids (created_by / updated_by columns hold auth user ids).
 * Returns { [userId]: name }. Needs staff.view; returns {} otherwise.
 */
export async function fetchStaffNamesByUserId(userIds) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return {};

  const rows = unwrap(
    await supabase.from('staff').select('user_id, display_name').in('user_id', ids)
  );
  return Object.fromEntries(rows.map((r) => [r.user_id, r.display_name]));
}
