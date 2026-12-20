import { unwrap, supabase } from './client';
import { activeOnly, softDelete } from './records';

// ----------------------------------------------------------------------

export const roleKeys = {
  all: ['roles'],
  list: ['roles', 'list'],
  permissions: ['roles', 'permissions'],
};

const ROLE_FIELDS = 'id, key, name, description, is_system, permissions, max_discount_percent';

/** Roles with the number of (non-deleted) staff using each. */
export async function fetchRoles() {
  const [roles, staff] = await Promise.all([
    supabase
      .from('roles')
      .select(ROLE_FIELDS)
      .is('deleted_at', null)
      .order('is_system', { ascending: false })
      .order('name'),
    activeOnly(supabase.from('staff').select('role_id')),
  ]);

  const counts = {};
  // staff.view may be missing: then counts stay empty
  (staff.data ?? []).forEach(({ role_id }) => {
    counts[role_id] = (counts[role_id] ?? 0) + 1;
  });

  return unwrap(roles).map((role) => ({ ...role, staffCount: counts[role.id] ?? 0 }));
}

/** The permission catalog, grouped by module in display order. */
export async function fetchPermissionGroups() {
  const rows = unwrap(
    await supabase.from('permissions').select('key, module, description, sort').order('sort')
  );

  const groups = [];
  rows.forEach((row) => {
    let group = groups.find((g) => g.module === row.module);
    if (!group) {
      group = { module: row.module, permissions: [] };
      groups.push(group);
    }
    group.permissions.push(row);
  });
  return groups;
}

export async function createRole(values) {
  return unwrap(await supabase.from('roles').insert(values).select(ROLE_FIELDS).single());
}

export async function updateRole({ id, ...patch }) {
  return unwrap(
    await supabase.from('roles').update(patch).eq('id', id).select(ROLE_FIELDS).single()
  );
}

export const deleteRole = (id) => softDelete('roles', id);
