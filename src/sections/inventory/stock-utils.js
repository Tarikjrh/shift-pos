// i18n-namespace: inventory
import { fixedT } from 'src/locales/t-key';

// ----------------------------------------------------------------------
// Pure helpers for the inventory screens (unit-tested in stock-utils.test.js).
// The database enforces the same rules; these only give early feedback.
// Texts are in the inventory namespace (other areas show them too: the location filter).
// ----------------------------------------------------------------------

const t = fixedT('inventory');

const qtyFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });

/** 12 -> "12", 2.5000 -> "2.5", null -> "—" (quantities have up to 4 decimals). */
export function formatQty(value) {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  return Number.isFinite(n) ? qtyFormat.format(n) : '—';
}

/** +3 / −2 / 0, for movement quantities. */
export function formatSignedQty(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  if (n > 0) return `+${qtyFormat.format(n)}`;
  if (n < 0) return `−${qtyFormat.format(-n)}`;
  return '0';
}

/** A typed quantity -> number (up to 4 decimals), or null when blank / not a number. */
export function parseQty(input) {
  if (input === null || input === undefined) return null;
  const text = String(input).trim().replace(',', '.');
  if (text === '' || !/^-?\d*\.?\d+$/.test(text)) return null;
  return Math.round(Number(text) * 10000) / 10000;
}

/** The location's own rule, else the business rule (PLAN.md §9). */
export function allowsNegativeStock(business, location) {
  if (location?.allow_negative_stock === true || location?.allow_negative_stock === false) {
    return location.allow_negative_stock;
  }
  return !!business?.allow_negative_stock;
}

/**
 * One adjustment line: mode 'add' | 'remove' | 'set', value as typed.
 * Returns { delta, after } (numbers) or null when the value isn't usable.
 */
export function previewAdjustment({ onHand, mode, value }) {
  const qty = parseQty(value);
  if (qty === null || qty < 0) return null;
  const current = Number(onHand) || 0;

  if (mode === 'set') return { delta: round4(qty - current), after: qty };
  const delta = mode === 'remove' ? -qty : qty;
  return { delta, after: round4(current + delta) };
}

/**
 * What to tell the person when a line leaves stock below zero:
 * null (fine), { severity: 'warning' } (allowed) or { severity: 'error' } (refused).
 */
export function negativeStockNotice(after, allowsNegative) {
  if (after === null || after === undefined || Number(after) >= 0) return null;
  return allowsNegative
    ? {
        severity: 'warning',
        message: t('Stock will go below zero ({{qty}}).', { qty: formatQty(after) }),
      }
    : {
        severity: 'error',
        message: t('Not enough stock: this location doesn’t allow negative stock.'),
      };
}

/**
 * Received quantities vs what was sent.
 * items: [{ id, quantity }], received: { [itemId]: typed quantity } (blank = as sent).
 * Returns { lines: [{ id, sent, received, difference }], discrepancies, missing, extra, valid }.
 */
export function receiveSummary(items, received = {}) {
  let valid = true;
  const lines = (items ?? []).map((item) => {
    const typed = received[item.id];
    const sent = Number(item.quantity);
    const qty = typed === undefined || typed === '' ? sent : parseQty(typed);
    if (qty === null || qty < 0) valid = false;
    const value = qty === null || qty < 0 ? sent : qty;
    return { id: item.id, sent, received: value, difference: round4(value - sent) };
  });

  const differing = lines.filter((l) => l.difference !== 0);
  return {
    lines,
    valid,
    discrepancies: differing.length,
    missing: round4(differing.reduce((sum, l) => sum + Math.max(-l.difference, 0), 0)),
    extra: round4(differing.reduce((sum, l) => sum + Math.max(l.difference, 0), 0)),
  };
}

/** Lines of a document (adjustment, transfer) must each be on it once. */
export function hasDuplicateVariants(lines) {
  const seen = new Set();
  return (lines ?? []).some((line) => {
    if (seen.has(line.variant_id)) return true;
    seen.add(line.variant_id);
    return false;
  });
}

/** Progress of a count: { counted, total, percent }. */
export function countProgress(count) {
  const total = Number(count?.item_count) || 0;
  const counted = Number(count?.counted_count) || 0;
  return { counted, total, percent: total ? Math.round((counted / total) * 100) : 0 };
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

// ----------------------------------------------------------------------
// Location filter of inventory lists: blank = the working location (header),
// 'all' = every location the person works at, else one location id.
// ----------------------------------------------------------------------

export const ALL_LOCATIONS = 'all';

export function resolveLocationFilter(value, workingLocationId) {
  if (value === ALL_LOCATIONS) return null;
  return value || workingLocationId || null;
}

/**
 * A <ListFilters> definition whose blank choice is the working location (it
 * follows the header); every location can also be picked explicitly, or all.
 */
export function locationFilterDef({ locations = [], working, label }) {
  return {
    key: 'location',
    label: label ?? t('Location'),
    allLabel: working
      ? t('Working location · {{name}}', { name: working.name })
      : t('All locations'),
    showAllLabel: true,
    minWidth: 200,
    options: [
      ...locations.map((l) => ({ value: l.id, label: l.name })),
      ...(working && locations.length > 1
        ? [{ value: ALL_LOCATIONS, label: t('All locations') }]
        : []),
    ],
  };
}
