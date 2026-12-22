// ----------------------------------------------------------------------

/**
 * Permissions come from the JWT, put there by the database's custom access
 * token hook (supabase/migrations/*_business_roles_staff.sql). The database
 * enforces them with RLS; the UI uses the same keys to hide what you can't do.
 *
 * Claims: app_role, app_permissions (string[] or ['*']), staff_id,
 * location_ids (string[] or ['*']).
 */

export const ALL = '*';

/** Decodes a JWT payload (no signature check: the server already verified it). */
export function decodeJwtPayload(token) {
  try {
    const payload = token.split('.')[1];
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json = decodeURIComponent(
      Array.from(atob(padded), (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join('')
    );
    return JSON.parse(json);
  } catch {
    return {};
  }
}

export function claimsFromToken(accessToken) {
  const claims = accessToken ? decodeJwtPayload(accessToken) : {};

  return {
    // false when the custom access token hook isn't enabled on the project
    hookActive: 'app_permissions' in claims,
    role: claims.app_role ?? null,
    permissions: Array.isArray(claims.app_permissions) ? claims.app_permissions : [],
    staffId: claims.staff_id ?? null,
    locationIds: Array.isArray(claims.location_ids) ? claims.location_ids : [],
    // the person's own language (Staff > Language), applied at sign-in
    language: claims.app_language ?? null,
  };
}

export function hasPermission(permissions, key) {
  if (!key) return true;
  return permissions.includes(ALL) || permissions.includes(key);
}

export function hasLocationAccess(locationIds, locationId) {
  return locationIds.includes(ALL) || locationIds.includes(locationId);
}

/**
 * Nav items declare `permission: 'key'` (or an array: any of them).
 * Items without one are always shown. Sections with nothing left are removed.
 */
export function filterNavByPermission(sections, can) {
  const allowed = (item) =>
    !item.permission ||
    (Array.isArray(item.permission) ? item.permission.some(can) : can(item.permission));

  const filterItems = (items = []) =>
    items.filter(allowed).flatMap((item) => {
      if (!item.children) return [item];
      const children = filterItems(item.children);
      return children.length ? [{ ...item, children }] : [];
    });

  return sections
    .map((section) => ({ ...section, items: filterItems(section.items) }))
    .filter((section) => section.items.length > 0);
}
