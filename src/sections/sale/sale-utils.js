// i18n-namespace: sales
import { tKey, fixedT } from 'src/locales/t-key';

// ----------------------------------------------------------------------
// Pure helpers for the sales screens (unit-tested in sale-utils.test.js).
// Labels are translation keys: show them with t(label).
// ----------------------------------------------------------------------

const t = fixedT('sales');

export const METHOD_LABELS = {
  cash: tKey('Cash'),
  card: tKey('Card'),
  transfer: tKey('Transfer'),
  other: tKey('Other'),
};

export const SALE_PERIODS = {
  today: tKey('Today'),
  yesterday: tKey('Yesterday'),
  last7: tKey('Last 7 days'),
  last30: tKey('Last 30 days'),
  this_month: tKey('This month'),
  last_month: tKey('Last month'),
};

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/**
 * { from, to } (ISO, `to` excluded) for a period key, in the device's time zone, or null.
 * "Last 7 days" includes today.
 */
export function periodRange(key, now = new Date()) {
  const today = startOfDay(now);
  const range = {
    today: [today, addDays(today, 1)],
    yesterday: [addDays(today, -1), today],
    last7: [addDays(today, -6), addDays(today, 1)],
    last30: [addDays(today, -29), addDays(today, 1)],
    this_month: [
      new Date(today.getFullYear(), today.getMonth(), 1),
      new Date(today.getFullYear(), today.getMonth() + 1, 1),
    ],
    last_month: [
      new Date(today.getFullYear(), today.getMonth() - 1, 1),
      new Date(today.getFullYear(), today.getMonth(), 1),
    ],
  }[key];
  return range ? { from: range[0].toISOString(), to: range[1].toISOString() } : null;
}

const name = (value) => value?.name ?? t('nobody');
const client = (value) => value?.name ?? t('walk-in');
const method = (value) =>
  METHOD_LABELS[value?.method] ? t(METHOD_LABELS[value.method]) : value?.method;

/** One line of a revision's changes, in words (in the current language). */
export function describeChange(change) {
  switch (change.field) {
    case 'client':
      return t('Client: {{from}} → {{to}}', { from: client(change.from), to: client(change.to) });
    case 'note':
      return change.to ? t('Note: “{{note}}”', { note: change.to }) : t('Note removed');
    case 'seller':
      return t('{{item}}: sold by {{from}} → {{to}}', {
        item: change.item,
        from: name(change.from),
        to: name(change.to),
      });
    case 'payment': {
      const from = method(change.from);
      const to = method(change.to);
      const { currency } = change;
      const reference = change.to?.reference;
      if (change.from?.method === change.to?.method) {
        return reference
          ? t('{{currency}} {{method}} payment: reference {{reference}}', {
              currency,
              method: to,
              reference,
            })
          : t('{{currency}} {{method}} payment: reference removed', { currency, method: to });
      }
      return reference && reference !== change.from?.reference
        ? t('{{currency}} payment: {{from}} → {{to}} (ref {{reference}})', {
            currency,
            from,
            to,
            reference,
          })
        : t('{{currency}} payment: {{from}} → {{to}}', { currency, from, to });
    }
    default:
      return change.field;
  }
}

/**
 * The edits a form produces against the sale (only what differs), for edit_sale.
 * draft: { clientId, note, sellers: { [lineId]: staffId }, payments: { [id]: { method, reference } } }
 */
export function saleChanges(detail, draft) {
  const changes = {};
  const sale = detail.sale;

  if ((draft.clientId ?? null) !== (sale.client_id ?? null))
    changes.client_id = draft.clientId ?? null;

  const note = (draft.note ?? '').trim() || null;
  if (note !== (sale.note ?? null)) changes.note = note;

  const lines = detail.items
    .filter((i) => draft.sellers?.[i.id] && draft.sellers[i.id] !== i.staff_id)
    .map((i) => ({ id: i.id, staff_id: draft.sellers[i.id] }));
  if (lines.length) changes.lines = lines;

  const payments = detail.payments
    .filter((p) => {
      const d = draft.payments?.[p.id];
      if (!d) return false;
      return (
        d.method !== p.method || ((d.reference ?? '').trim() || null) !== (p.reference ?? null)
      );
    })
    .map((p) => ({
      id: p.id,
      method: draft.payments[p.id].method,
      reference: (draft.payments[p.id].reference ?? '').trim() || null,
    }));
  if (payments.length) changes.payments = payments;

  return changes;
}
