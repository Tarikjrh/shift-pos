// ----------------------------------------------------------------------
// Pure helpers for the sales screens (unit-tested in sale-utils.test.js).
// ----------------------------------------------------------------------

export const METHOD_LABELS = { cash: 'Cash', card: 'Card', transfer: 'Transfer', other: 'Other' };

export const SALE_PERIODS = {
  today: 'Today',
  yesterday: 'Yesterday',
  last7: 'Last 7 days',
  last30: 'Last 30 days',
  this_month: 'This month',
  last_month: 'Last month',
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

const name = (value) => value?.name ?? 'nobody';

/** One line of a revision's changes, in words. */
export function describeChange(change) {
  switch (change.field) {
    case 'client':
      return `Client: ${change.from?.name ?? 'walk-in'} → ${change.to?.name ?? 'walk-in'}`;
    case 'note':
      return change.to ? `Note: “${change.to}”` : 'Note removed';
    case 'seller':
      return `${change.item}: sold by ${name(change.from)} → ${name(change.to)}`;
    case 'payment': {
      const from = METHOD_LABELS[change.from?.method] ?? change.from?.method;
      const to = METHOD_LABELS[change.to?.method] ?? change.to?.method;
      const ref =
        change.to?.reference && change.to.reference !== change.from?.reference
          ? ` (ref ${change.to.reference})`
          : '';
      return from === to
        ? `${change.currency} ${from} payment: reference ${change.to?.reference ?? 'removed'}`
        : `${change.currency} payment: ${from} → ${to}${ref}`;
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
