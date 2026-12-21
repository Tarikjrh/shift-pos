import { parseTenantAddress, validateTenantConfig } from './tenant-address';

// ----------------------------------------------------------------------

/**
 * Which Supabase project (tenant) this app talks to.
 *
 * - Web: each tenant has its own Vercel project with its own env vars
 *   (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_TENANT_NAME).
 * - Desktop app: built without a tenant (vite --mode electron). The till is set up once from
 *   the tenant's web address (<DeviceSetupView />): we read `<address>/tenant.json` (emitted at
 *   build time, see vite.config.js) and store it on the device, which overrides the env values.
 *
 * Only public values live here: the anon key is meant to be shipped to clients.
 */

const DEVICE_STORAGE_KEY = 'shiftpos.tenant';

function readDeviceConfig() {
  try {
    const raw = window.localStorage.getItem(DEVICE_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function isValid(config) {
  return Boolean(config?.supabaseUrl && config?.supabaseAnonKey);
}

export function getTenantConfig() {
  const device = readDeviceConfig();

  if (isValid(device)) {
    return { ...device, source: 'device' };
  }

  return {
    name: import.meta.env.VITE_TENANT_NAME ?? '',
    supabaseUrl: import.meta.env.VITE_SUPABASE_URL ?? '',
    supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY ?? '',
    source: 'env',
  };
}

export function isTenantConfigured() {
  return isValid(getTenantConfig());
}

/**
 * Desktop setup: read a tenant's public config from its web address
 * ("acme.shiftpos.app"). In the desktop app the main process fetches it (the bundled app's
 * origin is app://shiftpos, so a browser fetch would hit CORS); elsewhere we fetch directly.
 * Resolves to { name, supabaseUrl, supabaseAnonKey, address }; throws a readable Error.
 */
export async function fetchTenantConfig(webAddress) {
  const origin = parseTenantAddress(webAddress);

  if (typeof window !== 'undefined' && window.shiftpos?.fetchTenantConfig) {
    const result = await window.shiftpos.fetchTenantConfig(origin);
    if (!result?.ok)
      throw new Error(result?.error || `No Shift POS business was found at ${origin}.`);
    return { ...validateTenantConfig(result.config), address: origin };
  }

  let response;
  try {
    response = await fetch(`${origin}/tenant.json`, { cache: 'no-store' });
  } catch {
    throw new Error(`Could not reach ${origin}. Check the address and the internet.`);
  }
  if (!response.ok) throw new Error(`No Shift POS business was found at ${origin}.`);

  return { ...validateTenantConfig(await response.json().catch(() => null)), address: origin };
}

export function saveDeviceTenantConfig(config) {
  if (!isValid(config)) throw new Error('Invalid tenant config');

  const { name = '', supabaseUrl, supabaseAnonKey, address = '' } = config;
  window.localStorage.setItem(
    DEVICE_STORAGE_KEY,
    JSON.stringify({ name, supabaseUrl, supabaseAnonKey, address })
  );
}

export function clearDeviceTenantConfig() {
  window.localStorage.removeItem(DEVICE_STORAGE_KEY);
}
