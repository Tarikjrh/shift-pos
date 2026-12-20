import { unwrap, supabase } from './client';

// ----------------------------------------------------------------------

export const staffKeys = {
  all: ['staff'],
  names: (userIds) => ['staff', 'names', userIds],
};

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
