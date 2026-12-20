import { createClient } from '@supabase/supabase-js';

import {
  getTillDevice,
  getTenantConfig,
  isTenantConfigured,
  setCurrentLocationId,
  getRequestContextHeaders,
} from 'src/tenant';

// ----------------------------------------------------------------------

const tenant = getTenantConfig();

// On a till, changes are recorded against the till's location.
setCurrentLocationId(getTillDevice()?.locationId ?? null);

/**
 * Adds device/location headers to every request so the audit log knows where
 * a change came from.
 */
function fetchWithRequestContext(input, init = {}) {
  const headers = new Headers(init.headers);

  Object.entries(getRequestContextHeaders()).forEach(([key, value]) => headers.set(key, value));

  return fetch(input, { ...init, headers });
}

/**
 * The tenant's Supabase client. When the tenant isn't configured the app shows
 * <TenantMissingView /> and never uses this, but the export must still exist.
 */
export const supabase = createClient(
  isTenantConfigured() ? tenant.supabaseUrl : 'http://localhost:54321',
  isTenantConfigured() ? tenant.supabaseAnonKey : 'tenant-not-configured',
  { global: { fetch: fetchWithRequestContext } }
);
