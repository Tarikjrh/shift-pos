import { parseQty } from 'src/sections/inventory/stock-utils';

// ----------------------------------------------------------------------
// Pure helpers for the purchasing screens (unit-tested). The database does
// the same maths when saving; these only show it before saving.
// ----------------------------------------------------------------------

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

/** Amount in a currency -> base amount, with `rate` = units of the currency per 1 base. */
export function toBaseAmount(amount, rate) {
  const r = Number(rate);
  if (!Number.isFinite(Number(amount)) || !r) return null;
  return round4(Number(amount) / r);
}

/**
 * Lines as typed: [{ quantity, unit_cost }] (strings or numbers).
 * Returns { total, totalBase, valid } — total in the order currency.
 */
export function orderTotals(lines, rate) {
  let valid = true;
  const total = (lines ?? []).reduce((sum, line) => {
    const qty = parseQty(line.quantity);
    const cost = parseQty(line.unit_cost);
    if (qty === null || qty <= 0 || cost === null || cost < 0) {
      valid = false;
      return sum;
    }
    return sum + qty * cost;
  }, 0);
  const rounded = round4(total);
  return { total: rounded, totalBase: toBaseAmount(rounded, rate), valid };
}

/**
 * Starting unit cost of a line in the order currency: the supplier's last cost
 * when it was in the same currency, else the item's cost (base) converted at
 * today's rate, else blank.
 */
export function defaultUnitCost({
  lastCost,
  lastCostCurrency,
  orderCurrency,
  variantCostBase,
  rate,
}) {
  if (lastCost !== null && lastCost !== undefined && lastCostCurrency === orderCurrency) {
    return Number(lastCost);
  }
  if (variantCostBase !== null && variantCostBase !== undefined && Number(rate)) {
    return round4(Number(variantCostBase) * Number(rate));
  }
  return null;
}

/** Rounds a quantity up to whole packs. */
export function roundUpToPack(quantity, packSize) {
  const qty = Number(quantity);
  const pack = Number(packSize) || 1;
  if (!Number.isFinite(qty) || qty <= 0) return pack;
  return round4(Math.ceil(round4(qty / pack)) * pack);
}

/**
 * Receiving form: items [{ id, quantity_remaining, unit_cost }], typed
 * { [itemId]: { quantity?, unit_cost? } } (blank quantity = what's still expected).
 * Returns { lines: [{ item_id, quantity, unit_cost }], units, valid, costChanged }.
 * Lines with 0 are left out (not received now).
 */
export function receivingLines(items, typed = {}) {
  let valid = true;
  let costChanged = false;
  const lines = [];

  (items ?? []).forEach((item) => {
    const entry = typed[item.id] ?? {};
    const qty =
      entry.quantity === undefined || entry.quantity === ''
        ? Number(item.quantity_remaining)
        : parseQty(entry.quantity);
    if (qty === null || qty < 0) {
      valid = false;
      return;
    }
    if (qty === 0) return;

    const line = { item_id: item.id, quantity: qty };
    if (entry.unit_cost !== undefined && entry.unit_cost !== '') {
      const cost = parseQty(entry.unit_cost);
      if (cost === null || cost < 0) {
        valid = false;
        return;
      }
      if (item.unit_cost === null || cost !== Number(item.unit_cost)) {
        line.unit_cost = cost;
        costChanged = true;
      }
    }
    lines.push(line);
  });

  const units = round4(lines.reduce((sum, l) => sum + l.quantity, 0));
  return { lines, units, valid: valid && lines.length > 0, costChanged };
}

/** Reorder suggestions grouped by supplier (null supplier last): [{ supplierId, supplierName, rows }]. */
export function groupBySupplier(rows) {
  const groups = new Map();
  (rows ?? []).forEach((row) => {
    const key = row.supplier_id ?? '';
    if (!groups.has(key)) {
      groups.set(key, {
        supplierId: row.supplier_id ?? null,
        supplierName: row.supplier_name ?? null,
        rows: [],
      });
    }
    groups.get(key).rows.push(row);
  });
  return [...groups.values()].sort((a, b) => {
    if (!a.supplierId) return 1;
    if (!b.supplierId) return -1;
    return (a.supplierName ?? '').localeCompare(b.supplierName ?? '');
  });
}
