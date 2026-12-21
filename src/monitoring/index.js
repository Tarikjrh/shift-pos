import { supabase } from 'src/lib/supabase';
import { getTenantConfig } from 'src/tenant';

import {
  scrubUrl,
  scrubEvent,
  shouldReport,
  normalizeError,
  scrubBreadcrumb,
  errorFingerprint,
} from './error-utils';

export { shouldReport } from './error-utils';

// ----------------------------------------------------------------------

/**
 * Error monitoring: every unexpected error goes to
 * - Sentry, when the build has VITE_SENTRY_DSN (one Sentry project for every tenant, tagged by
 *   tenant; the SDK is loaded only then), and
 * - the tenant's own database (log_app_error → app_errors, Settings > App errors), when
 *   someone is signed in.
 * Errors come from window error / unhandledrejection, React's root (main.jsx), failed queries and
 * mutations that aren't the user's doing (src/lib/query-client.js) and the desktop app's main
 * process (window.shiftpos.onMainError). Call captureError() for anything else worth knowing.
 * Personal data stays out: no IPs, emails or names in Sentry (staff id only), no query strings.
 */

const DSN = import.meta.env.VITE_SENTRY_DSN || '';
const RELEASE = import.meta.env.VITE_APP_VERSION || 'dev';
const SOURCE = typeof window !== 'undefined' && window.shiftpos ? 'desktop' : 'web';
const REPEAT_MS = 10 * 1000;

let sentry = null; // the SDK, once loaded
let started = false;
const queue = []; // errors captured before Sentry finished loading
const recent = new Map(); // fingerprint -> last time sent (client-side throttle)
let user = null;

function route() {
  try {
    return scrubUrl(window.location.pathname);
  } catch {
    return null;
  }
}

async function logToTenant(details, source, context) {
  try {
    const { data } = await supabase.auth.getSession();
    if (!data?.session) return; // signed out: Sentry only
    await supabase.rpc('log_app_error', {
      p: {
        fingerprint: details.fingerprint,
        source,
        kind: details.kind,
        message: details.message,
        stack: details.stack,
        route: route(),
        release: RELEASE,
        user_agent: navigator.userAgent.slice(0, 300),
        context,
      },
    });
  } catch {
    // a failed error report must not cause another one
  }
}

function sendToSentry(error, details, source, context) {
  if (!DSN) return;
  if (!sentry) {
    queue.push([error, details, source, context]);
    return;
  }
  sentry.withScope((scope) => {
    scope.setTag('source', source);
    scope.setFingerprint([details.fingerprint]);
    if (context && Object.keys(context).length) scope.setContext('details', context);
    sentry.captureException(error);
  });
}

/**
 * Reports an error (if it's worth it: see shouldReport). `source` is web / desktop /
 * desktop-main; `context` a small object of extra facts (no personal data).
 */
export function captureError(error, { source = SOURCE, context = {}, force = false } = {}) {
  if (!force && !shouldReport(error)) return;
  const normalized = normalizeError(error);
  const details = { ...normalized, fingerprint: errorFingerprint(normalized) };

  const now = Date.now();
  if (now - (recent.get(details.fingerprint) ?? 0) < REPEAT_MS) return;
  recent.set(details.fingerprint, now);

  sendToSentry(
    error instanceof Error ? error : new Error(details.message),
    details,
    source,
    context
  );
  logToTenant(details, source, context);
}

/** The signed-in person, for Sentry (staff id and role only). */
export function setMonitoringUser(next) {
  user = next?.staffId ? { id: next.staffId, role: next.role ?? null } : null;
  sentry?.setUser(user ? { id: user.id } : null);
  sentry?.setTag('role', user?.role ?? 'signed-out');
}

async function startSentry() {
  const Sentry = await import('@sentry/react');
  const tenant = getTenantConfig();
  Sentry.init({
    dsn: DSN,
    release: `shift-pos@${RELEASE}`,
    environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || import.meta.env.MODE,
    sendDefaultPii: false,
    // errors are captured by captureError() only (one path, one filter): not by Sentry's global
    // handlers, nor by its wrapping of timers and event listeners
    integrations: (defaults) =>
      defaults.filter((i) => !['GlobalHandlers', 'BrowserApiErrors'].includes(i.name)),
    tracesSampleRate: 0,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
    initialScope: {
      tags: { tenant: tenant?.name || 'unknown', shell: SOURCE },
    },
  });
  sentry = Sentry;
  setMonitoringUser(user);
  queue
    .splice(0)
    .forEach(([error, details, source, context]) => sendToSentry(error, details, source, context));
}

/** Starts monitoring: global error listeners, Sentry (if configured), desktop main-process errors. */
export function initMonitoring() {
  if (started || typeof window === 'undefined') return;
  started = true;

  window.addEventListener('error', (event) => {
    // resource load errors (an image) have no error object
    if (event.error) captureError(event.error);
  });
  window.addEventListener('unhandledrejection', (event) => captureError(event.reason));
  window.shiftpos?.onMainError?.((error) =>
    captureError(Object.assign(new Error(error?.message ?? 'Main process error'), error ?? {}), {
      source: 'desktop-main',
      force: true,
    })
  );

  if (DSN) {
    startSentry().catch(() => {
      queue.length = 0; // Sentry couldn't load (offline): the tenant log still gets errors
    });
  }
}

/** React 19 root error callbacks (createRoot options). */
export const rootErrorHandlers = {
  onUncaughtError: (error, info) =>
    captureError(error, {
      force: true,
      context: { componentStack: info?.componentStack?.slice(0, 2000) },
    }),
  onCaughtError: (error, info) =>
    captureError(error, {
      force: true,
      context: { componentStack: info?.componentStack?.slice(0, 2000) },
    }),
};
