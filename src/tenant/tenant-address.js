// ----------------------------------------------------------------------

/**
 * Tenant setup on a desktop till: the person types the business's web address
 * ("acme.shiftpos.app"), we read `<origin>/tenant.json` and keep it on the device.
 *
 * Pure functions with no imports: the Electron main process uses them too
 * (electron/tenant.js), so keep this file free of `src/` aliases and import.meta.env.
 */

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

function isLocalHost(hostname) {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]'
  );
}

/**
 * The origin to read tenant.json from, from what the person typed.
 * https is assumed and required, except for this computer (localhost) in development.
 * Throws an Error with a readable message.
 */
export function parseTenantAddress(input) {
  const text = String(input ?? '').trim();

  if (!text) throw new Error("Enter your business's web address.");
  if (/\s/.test(text)) throw new Error('A web address has no spaces.');

  const hasScheme = SCHEME.test(text);
  if (hasScheme && !/^https?:\/\//i.test(text)) {
    throw new Error('Enter a web address, like acme.shiftpos.app.');
  }

  let url;
  try {
    url = new URL(hasScheme ? text : `https://${text}`);
  } catch {
    throw new Error('That is not a valid web address.');
  }

  const local = isLocalHost(url.hostname);

  if (!hasScheme && local) url.protocol = 'http:';
  if (url.protocol === 'http:' && !local) {
    throw new Error('The address must start with https://');
  }
  if (url.username || url.password) throw new Error('That is not a valid web address.');
  if (!local && !url.hostname.includes('.')) {
    throw new Error('Enter the full address, like acme.shiftpos.app.');
  }

  return url.origin;
}

function isSupabaseUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || (url.protocol === 'http:' && isLocalHost(url.hostname));
  } catch {
    return false;
  }
}

/**
 * Checks the JSON read from tenant.json and keeps only the public fields.
 * Throws when it isn't a Shift POS tenant config.
 */
export function validateTenantConfig(config) {
  const name = typeof config?.name === 'string' ? config.name.trim().slice(0, 200) : '';
  const supabaseUrl = typeof config?.supabaseUrl === 'string' ? config.supabaseUrl.trim() : '';
  const supabaseAnonKey =
    typeof config?.supabaseAnonKey === 'string' ? config.supabaseAnonKey.trim() : '';

  if (!isSupabaseUrl(supabaseUrl) || !/^[\w.-]{20,4000}$/.test(supabaseAnonKey)) {
    throw new Error('That address is not set up for Shift POS.');
  }

  return { name, supabaseUrl: supabaseUrl.replace(/\/+$/, ''), supabaseAnonKey };
}
