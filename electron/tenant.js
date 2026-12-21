import { net } from 'electron';

import { parseTenantAddress, validateTenantConfig } from '../src/tenant/tenant-address.js';

// ----------------------------------------------------------------------

/**
 * Reads `<address>/tenant.json` from the main process: no CORS (the bundled app's origin is
 * app://shiftpos), and the response is checked before the renderer sees it.
 * Returns { ok: true, config } or { ok: false, error }.
 */
export async function fetchTenantConfig(address) {
  try {
    const origin = parseTenantAddress(address);
    let response;
    try {
      response = await net.fetch(`${origin}/tenant.json`, {
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      return { ok: false, error: `Could not reach ${origin}. Check the address and the internet.` };
    }
    if (!response.ok) return { ok: false, error: `No Shift POS business was found at ${origin}.` };

    let json;
    try {
      json = await response.json();
    } catch {
      return { ok: false, error: `No Shift POS business was found at ${origin}.` };
    }
    return { ok: true, config: { ...validateTenantConfig(json), address: origin } };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}
