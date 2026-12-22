// i18n-namespace: common
import { tKey, fixedT } from 'src/locales/t-key';

const t = fixedT('common');

// ----------------------------------------------------------------------

/** Columns never shown in a history entry (stamps, internals). */
const ALWAYS_HIDDEN = new Set([
  'id',
  'created_at',
  'created_by',
  'updated_at',
  'updated_by',
  'deleted_at',
  'deleted_by',
  'sort',
]);

export const ACTION_LABELS = {
  insert: tKey('Created'),
  update: tKey('Changed'),
  soft_delete: tKey('Deleted'),
  restore: tKey('Restored'),
  delete: tKey('Removed'),
};

/** "price_min" -> "Price min" */
export function humanizeField(field) {
  const text = field.replace(/_id$/, '').replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * A value as short text: booleans Yes/No, empty "—", lists joined, lookups by id. A lookup can
 * also be a function (value) -> text (return undefined to fall back to the default).
 */
export function formatHistoryValue(value, lookup) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof lookup === 'function') {
    const text = lookup(value);
    if (text !== undefined) return text === '' ? '—' : text;
  }
  if (lookup && typeof value === 'string' && lookup[value] !== undefined) return lookup[value];
  if (typeof value === 'boolean') return value ? t('Yes') : t('No');
  if (Array.isArray(value)) {
    return value.length ? value.map((v) => formatHistoryValue(v, lookup)).join(', ') : '—';
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/**
 * Turns one audit_log row into what the History tab shows.
 * options: { fieldLabels: { price: 'Price' }, hiddenFields: ['cost'],
 *            lookups: { category_id: { [id]: name }, files: (list) => names } }
 * Returns { action, label, changes: [{ field, label, from, to }] }.
 * For inserts, `changes` lists the values that were set (empty ones skipped).
 */
export function describeAuditEntry(
  entry,
  { fieldLabels = {}, hiddenFields = [], lookups = {} } = {}
) {
  const hidden = new Set([...ALWAYS_HIDDEN, ...hiddenFields]);
  const labelOf = (field) => fieldLabels[field] ?? humanizeField(field);
  const show = (field, value) => formatHistoryValue(value, lookups[field]);

  let fields = [];
  if (entry.action === 'insert') {
    fields = Object.keys(entry.new_data ?? {}).filter((f) => {
      const v = entry.new_data[f];
      return v !== null && v !== '' && !(Array.isArray(v) && !v.length);
    });
  } else if (entry.action === 'update') {
    fields = entry.changed_fields ?? [];
  }

  const changes = fields
    .filter((field) => !hidden.has(field))
    .map((field) => ({
      field,
      label: labelOf(field),
      from: entry.action === 'insert' ? null : show(field, entry.old_data?.[field]),
      to: show(field, entry.new_data?.[field]),
    }));

  return {
    action: entry.action,
    label: ACTION_LABELS[entry.action] ? t(ACTION_LABELS[entry.action]) : entry.action,
    changes,
  };
}
