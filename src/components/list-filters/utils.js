// ----------------------------------------------------------------------

/**
 * Filter definitions for <ListFilters> / <ListFiltersResult>:
 *   { key: 'status', label: 'Status', allLabel: 'Any status',
 *     options: [{ value: 'active', label: 'Active', depth?: 0 }], minWidth?: 160 }
 * Filters set some other way (number/date inputs) can pass formatValue: (value) => text
 * instead of options, for their chip.
 */

/** The label of a filter value, falling back to the raw value while options load. */
export function filterValueLabel(def, value) {
  if (def.formatValue) return def.formatValue(value);
  return def.options?.find((o) => String(o.value) === String(value))?.label ?? value;
}

/**
 * Chips for the active search and filters, in definition order.
 * Returns [{ key, label, value, valueLabel }]. Filters with no definition are skipped.
 */
export function activeFilterChips({ filters = {}, q = '', defs = [], searchLabel = 'Search' }) {
  const chips = [];

  if (q && q.trim()) {
    chips.push({ key: 'q', label: searchLabel, value: q, valueLabel: q.trim() });
  }

  defs.forEach((def) => {
    const value = filters[def.key];
    if (value === undefined || value === null || value === '') return;
    chips.push({ key: def.key, label: def.label, value, valueLabel: filterValueLabel(def, value) });
  });

  return chips;
}
