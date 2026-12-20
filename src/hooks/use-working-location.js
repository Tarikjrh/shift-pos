import { useQuery } from '@tanstack/react-query';
import { useMemo, useEffect, useCallback, useSyncExternalStore } from 'react';

import { staffKeys, locationKeys, fetchMyStaff, fetchLocations } from 'src/api';
import {
  getTillDevice,
  getWorkingLocationId,
  setWorkingLocationId,
  resolveWorkingLocation,
  subscribeWorkingLocation,
} from 'src/tenant';

import { usePermissions, useAuthContext } from 'src/auth/hooks';

// ----------------------------------------------------------------------

/**
 * The location this device works at (picked in the header).
 *
 * const { location, locationId, locations, setLocationId, locked } = useWorkingLocation();
 *
 * locations: the active locations the person may use. On a registered till the
 * location is the till's store and can't be changed (locked).
 */
export function useWorkingLocation() {
  const { user } = useAuthContext();
  const { canAccessLocation } = usePermissions();

  const storedId = useSyncExternalStore(subscribeWorkingLocation, getWorkingLocationId);

  const all = useQuery({
    queryKey: locationKeys.list,
    queryFn: fetchLocations,
    enabled: !!user,
  });
  const me = useQuery({
    queryKey: staffKeys.me,
    queryFn: () => fetchMyStaff(user?.id),
    enabled: !!user?.id,
  });

  const till = getTillDevice();

  // people with locations.manage can see every location, but only work where they have access
  const locations = useMemo(
    () => (all.data ?? []).filter((l) => l.is_active && canAccessLocation(l.id)),
    [all.data, canAccessLocation]
  );

  const location = useMemo(
    () =>
      resolveWorkingLocation({
        locations,
        storedId,
        tillLocationId: till?.locationId,
        defaultLocationId: me.data?.default_location_id,
      }),
    [locations, storedId, till?.locationId, me.data?.default_location_id]
  );

  // keep the stored id (and the x-location-id header) on a valid location
  useEffect(() => {
    if (all.isSuccess && (location?.id ?? null) !== storedId) {
      setWorkingLocationId(location?.id ?? null);
    }
  }, [all.isSuccess, location?.id, storedId]);

  const setLocationId = useCallback(
    (id) => {
      if (!till) setWorkingLocationId(id);
    },
    [till]
  );

  return {
    location,
    locationId: location?.id ?? null,
    locations,
    setLocationId,
    locked: !!till,
    isPending: all.isPending,
  };
}
