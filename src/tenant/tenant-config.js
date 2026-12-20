// ----------------------------------------------------------------------

/**
 * Which Supabase project (tenant) this app talks to.
 *
 * - Web: each tenant has its own Vercel project with its own env vars
 *   (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_TENANT_NAME).
 * - Electron (phase 6): the till is set up once from the tenant's web address.
 *   We fetch `<address>/tenant.json` (emitted at build time, see vite.config.js)
 *   and store it on the device, which overrides the env values.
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
 * Electron setup: read a tenant's public config from its web address.
 * @param {string} webAddress e.g. "acme.shiftpos.app" or "https://acme.shiftpos.app"
 */
export async function fetchTenantConfig(webAddress) {
  const base = /^https?:\/\//i.test(webAddress) ? webAddress : `https://${webAddress}`;
  const response = await fetch(new URL('/tenant.json', base), { cache: 'no-store' });

  if (!response.ok) {
    throw new Error(`No Shift POS tenant found at ${base}`);
  }

  const config = await response.json();

  if (!isValid(config)) {
    throw new Error(`The tenant at ${base} is not configured correctly`);
  }

  return config;
}

export function saveDeviceTenantConfig(config) {
  if (!isValid(config)) throw new Error('Invalid tenant config');

  const { name = '', supabaseUrl, supabaseAnonKey } = config;
  window.localStorage.setItem(
    DEVICE_STORAGE_KEY,
    JSON.stringify({ name, supabaseUrl, supabaseAnonKey })
  );
}

export function clearDeviceTenantConfig() {
  window.localStorage.removeItem(DEVICE_STORAGE_KEY);
}
