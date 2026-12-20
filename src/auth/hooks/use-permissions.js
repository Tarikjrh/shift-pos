import { useMemo, useCallback } from 'react';

import { useAuthContext } from './use-auth-context';
import { hasPermission, hasLocationAccess } from '../permissions';

// ----------------------------------------------------------------------

/**
 * const { can } = usePermissions();
 * {can('sales.refund') && <RefundButton />}
 */
export function usePermissions() {
  const { user } = useAuthContext();

  const permissions = useMemo(() => user?.permissions ?? [], [user?.permissions]);
  const locationIds = useMemo(() => user?.locationIds ?? [], [user?.locationIds]);

  const can = useCallback((key) => hasPermission(permissions, key), [permissions]);
  const canAny = useCallback((keys) => keys.some((key) => can(key)), [can]);
  const canAll = useCallback((keys) => keys.every((key) => can(key)), [can]);
  const canAccessLocation = useCallback(
    (locationId) => hasLocationAccess(locationIds, locationId),
    [locationIds]
  );

  return {
    role: user?.role ?? null,
    staffId: user?.staffId ?? null,
    permissions,
    locationIds,
    isStaff: Boolean(user?.staffId),
    hookActive: user?.hookActive ?? false,
    can,
    canAny,
    canAll,
    canAccessLocation,
  };
}
