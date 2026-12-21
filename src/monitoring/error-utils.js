// ----------------------------------------------------------------------

/**
 * Pure helpers for error monitoring (unit-tested): what to report, how to group it, and
 * keeping personal data out (search terms and filters travel in URL query strings).
 */

/** { kind, message, stack } from anything that was thrown. */
export function normalizeError(error) {
  if (error instanceof Error) {
    return {
      kind: error.name || 'Error',
      message: String(error.message || error.name || 'Error').slice(0, 1000),
      stack: error.stack ? String(error.stack).slice(0, 8000) : null,
    };
  }
  if (error && typeof error === 'object' && 'message' in error) {
    return {
      kind: String(error.name ?? 'Error'),
      message: String(error.message).slice(0, 1000),
      stack: null,
    };
  }
  return { kind: 'Error', message: String(error ?? 'Unknown error').slice(0, 1000), stack: null };
}

// Codes of errors that are the user's doing or expected answers, not bugs: validation (22),
// constraint (23), permission (42), state (55), our raised messages (P0), PostgREST (PGRST).
const EXPECTED_CODE = /^(22|23|42|55|P0|PGRST)/;
const EXPECTED_NAMES = new Set(['AbortError', 'ApprovalCancelled']);

/** Should this error be reported? Expected answers and lost connections are not bugs. */
export function shouldReport(error) {
  if (!error) return false;
  const name = error.name ?? '';
  if (EXPECTED_NAMES.has(name)) return false;

  const code = error.code ? String(error.code) : '';
  const status = Number(error.status) || 0;
  if (name === 'ApiError') {
    if (EXPECTED_CODE.test(code)) return false;
    if (status >= 400 && status < 500) return false;
  }

  const message = String(error.message ?? '');
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(message)) {
    // a lost connection, unless it's the app's own code failing to load (after a deploy)
    return /dynamically imported module|importing a module script/i.test(message);
  }
  return true;
}

const HEX_OR_NUMBER =
  /\b(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|0x[0-9a-f]+|\d+)\b/gi;
const URLS = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;

/** The first stack frame's function and file, without line numbers or build hashes. */
function topFrame(stack) {
  const line = String(stack ?? '')
    .split('\n')
    .map((l) => l.trim())
    .find((l) => /^at |@/.test(l));
  if (!line) return '';
  return line
    .replace(/:\d+(:\d+)?\)?$/, '')
    .replace(/[-.][0-9A-Za-z_]{8}\.(m?js)/, '.$1')
    .replace(/\?.*$/, '')
    .replace(/^.*\/assets\//, '');
}

/** 32-bit FNV-1a, as 8 hex digits. */
/* eslint-disable no-bitwise */
function fnv1a(text, seed = 0x811c9dc5) {
  let hash = seed;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
/* eslint-enable no-bitwise */

/** Groups the same error: kind + message without ids / numbers / URLs + top frame. */
export function errorFingerprint({ kind, message, stack }) {
  const text = [
    kind ?? '',
    String(message ?? '')
      .replace(URLS, '<url>')
      .replace(HEX_OR_NUMBER, '#'),
    topFrame(stack),
  ].join('|');
  return `${fnv1a(text)}${fnv1a(text, 0x01000193)}`;
}

/** A URL without its query string or hash (they carry searches, names, phone numbers). */
export function scrubUrl(url) {
  if (typeof url !== 'string') return url;
  return url.replace(/[?#].*$/, '');
}

const EMAILS = /[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}/gi;
const LONG_NUMBERS = /\+?\d[\d\s-]{6,}\d/g;

/** Masks emails and phone-like numbers (7+ digits) in text sent off the tenant. */
export function scrubText(text) {
  if (typeof text !== 'string') return text;
  return text.replace(EMAILS, '<email>').replace(LONG_NUMBERS, '<number>');
}

/** Removes personal data from a Sentry event before it's sent. */
export function scrubEvent(event) {
  if (!event) return event;
  const next = { ...event };
  if (typeof next.message === 'string') next.message = scrubText(next.message);
  if (next.exception?.values) {
    next.exception = {
      ...next.exception,
      values: next.exception.values.map((v) => ({ ...v, value: scrubText(v.value) })),
    };
  }
  if (next.request) {
    next.request = { url: scrubUrl(next.request.url) };
  }
  if (next.user) {
    next.user = next.user.id ? { id: next.user.id } : undefined;
  }
  if (Array.isArray(next.breadcrumbs)) {
    next.breadcrumbs = next.breadcrumbs.map(scrubBreadcrumb).filter(Boolean);
  }
  return next;
}

/** Keeps navigation / request / click breadcrumbs without query strings; drops console noise. */
export function scrubBreadcrumb(crumb) {
  if (!crumb) return crumb;
  if (crumb.category === 'console' && crumb.level !== 'error') return null;
  const next = { ...crumb };
  if (typeof next.message === 'string') next.message = scrubText(next.message);
  if (next.data) {
    next.data = { ...next.data };
    ['url', 'from', 'to'].forEach((key) => {
      if (key in next.data) next.data[key] = scrubUrl(next.data[key]);
    });
  }
  if (next.category === 'console') next.data = undefined;
  return next;
}
