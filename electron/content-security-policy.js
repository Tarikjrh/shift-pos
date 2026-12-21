// ----------------------------------------------------------------------

/**
 * The Content-Security-Policy of the app, for the desktop app (electron/main.js, on every
 * app://shiftpos response) and the web (vercel.json, checked equal by a unit test; also used by
 * `vite preview`). Import-free: the main process loads it as is.
 *
 * What the app needs:
 * - scripts: only its own bundle; 'wasm-unsafe-eval' for the PDF layout engine (yoga, WebAssembly)
 * - styles: its own + inline (MUI / emotion inject <style> tags at run time)
 * - network: data: (the PDF engine's inline WebAssembly / fonts), the tenant's Supabase project
 *   (REST, auth, storage, realtime), Sentry (error reports) and the Iconify API for icons
 *   outside the offline set (src/components/iconify/icon-sets.js)
 * - images: own, data:/blob: (previews, generated PDFs), Supabase storage (logos, product pictures)
 * The Supabase project is per tenant, so its host is a wildcard (*.supabase.co). A tenant on a
 * custom Supabase domain would need it added here.
 */

export const SUPABASE_SOURCES = ['https://*.supabase.co', 'wss://*.supabase.co'];
// Sentry's ingest hosts (o<org>.ingest.<region>.sentry.io), for error reports (src/monitoring)
export const SENTRY_SOURCES = ['https://*.sentry.io'];
export const ICON_API_SOURCES = [
  'https://api.iconify.design',
  'https://api.simplesvg.com',
  'https://api.unisvg.com',
];

export function cspDirectives({ web = false } = {}) {
  const directives = {
    'default-src': ["'self'"],
    'script-src': ["'self'", "'wasm-unsafe-eval'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https://*.supabase.co'],
    'font-src': ["'self'", 'data:'],
    // data: — the PDF engine fetches its inline WebAssembly / fonts (nothing leaves the device)
    'connect-src': ["'self'", 'data:', ...SUPABASE_SOURCES, ...SENTRY_SOURCES, ...ICON_API_SOURCES],
    'media-src': ["'self'", 'blob:'],
    'frame-src': ["'self'", 'blob:'],
    'worker-src': ["'self'", 'blob:'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
  };
  if (web) {
    // only meaningful as an HTTP header on the web
    directives['frame-ancestors'] = ["'none'"];
    directives['upgrade-insecure-requests'] = [];
  }
  return directives;
}

export function contentSecurityPolicy(options) {
  return Object.entries(cspDirectives(options))
    .map(([name, values]) => [name, ...values].join(' '))
    .join('; ');
}
