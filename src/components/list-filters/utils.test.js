import { it, expect, describe } from 'vitest';

import { filterValueLabel, activeFilterChips } from './utils';

const DEFS = [
  {
    key: 'status',
    label: 'Status',
    options: [
      { value: 'active', label: 'Active' },
      { value: 'inactive', label: 'Inactive' },
    ],
  },
  { key: 'role', label: 'Role', options: [] },
];

describe('activeFilterChips', () => {
  it('is empty without search or filters', () => {
    expect(activeFilterChips({ defs: DEFS })).toEqual([]);
  });

  it('lists the search first, then filters in definition order with their labels', () => {
    expect(
      activeFilterChips({ q: ' mona ', filters: { role: 'r1', status: 'active' }, defs: DEFS })
    ).toEqual([
      { key: 'q', label: 'Search', value: ' mona ', valueLabel: 'mona' },
      { key: 'status', label: 'Status', value: 'active', valueLabel: 'Active' },
      { key: 'role', label: 'Role', value: 'r1', valueLabel: 'r1' },
    ]);
  });

  it('skips empty values and filters without a definition', () => {
    expect(activeFilterChips({ filters: { status: '', other: 'x' }, defs: DEFS })).toEqual([]);
  });
});

describe('filterValueLabel', () => {
  it('matches numbers and strings alike', () => {
    expect(filterValueLabel({ options: [{ value: 1, label: 'One' }] }, '1')).toBe('One');
  });
  it('uses formatValue when given', () => {
    expect(filterValueLabel({ formatValue: (v) => `$${v}` }, '500')).toBe('$500');
  });
});
