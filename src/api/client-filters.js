// ----------------------------------------------------------------------

/**
 * Client list filters (state in the URL through useServerTable). Turned into PostgREST
 * conditions by clientFilterConditions(); fetchClients() applies them (applyClientFilters).
 *
 *   tag=<uuid>           has this tag
 *   consent=sms|whatsapp|email|any|none
 *   month=1..12          birthday month
 *   spent_min, spent_max total spent (net, base currency), inclusive
 *   visits_min, visits_max
 *   last_after=YYYY-MM-DD   last visit on or after that day
 *   last_before=YYYY-MM-DD  last visit before that day (never visited isn't included)
 *   status=deleted       the bin (needs clients.delete)
 */

export const CLIENT_FILTER_KEYS = [
  'tag',
  'consent',
  'month',
  'spent_min',
  'spent_max',
  'visits_min',
  'visits_max',
  'last_after',
  'last_before',
  'status',
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A non-negative number from a URL value, or null. */
export function parseFilterNumber(value, { integer = false } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return integer ? Math.floor(n) : n;
}

/** Midnight (local time) at the start of a YYYY-MM-DD day, as ISO, or null. */
export function startOfDayIso(value) {
  if (!DATE_RE.test(value ?? '')) return null;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date.toISOString();
}

/**
 * The conditions for the given filters: [{ op, column, value }] with op one of
 * eq / gte / lte / lt / contains / or (value is a PostgREST or-string) / deleted / live.
 * Bad values are skipped, never sent.
 */
export function clientFilterConditions(filters = {}) {
  const out = [];

  out.push({ op: filters.status === 'deleted' ? 'deleted' : 'live' });

  if (/^[0-9a-f-]{36}$/i.test(filters.tag ?? '')) {
    out.push({ op: 'contains', column: 'tag_ids', value: [filters.tag] });
  }

  switch (filters.consent) {
    case 'sms':
    case 'whatsapp':
    case 'email':
      out.push({ op: 'eq', column: `${filters.consent}_consent`, value: true });
      break;
    case 'any':
      out.push({
        op: 'or',
        value: 'sms_consent.is.true,whatsapp_consent.is.true,email_consent.is.true',
      });
      break;
    case 'none':
      out.push({ op: 'eq', column: 'sms_consent', value: false });
      out.push({ op: 'eq', column: 'whatsapp_consent', value: false });
      out.push({ op: 'eq', column: 'email_consent', value: false });
      break;
    default:
  }

  const month = parseFilterNumber(filters.month, { integer: true });
  if (month >= 1 && month <= 12) out.push({ op: 'eq', column: 'birth_month', value: month });

  const spentMin = parseFilterNumber(filters.spent_min);
  if (spentMin !== null) out.push({ op: 'gte', column: 'total_spent', value: spentMin });
  const spentMax = parseFilterNumber(filters.spent_max);
  if (spentMax !== null) out.push({ op: 'lte', column: 'total_spent', value: spentMax });

  const visitsMin = parseFilterNumber(filters.visits_min, { integer: true });
  if (visitsMin !== null) out.push({ op: 'gte', column: 'visit_count', value: visitsMin });
  const visitsMax = parseFilterNumber(filters.visits_max, { integer: true });
  if (visitsMax !== null) out.push({ op: 'lte', column: 'visit_count', value: visitsMax });

  const after = startOfDayIso(filters.last_after);
  if (after) out.push({ op: 'gte', column: 'last_visit_at', value: after });
  const before = startOfDayIso(filters.last_before);
  if (before) out.push({ op: 'lt', column: 'last_visit_at', value: before });

  return out;
}

/** Applies clientFilterConditions() to a supabase-js query. */
export function applyClientFilters(query, filters) {
  return clientFilterConditions(filters).reduce((q, c) => {
    switch (c.op) {
      case 'live':
        return q.is('deleted_at', null);
      case 'deleted':
        return q.not('deleted_at', 'is', null);
      case 'contains':
        return q.contains(c.column, c.value);
      case 'or':
        return q.or(c.value);
      default:
        return q[c.op](c.column, c.value);
    }
  }, query);
}
