import { it, expect, describe } from 'vitest';

import {
  toBase,
  periodDates,
  receiptPath,
  displayStatus,
  convertAmount,
  buildCategoryTree,
  categoryWithDescendants,
} from './expense-utils';

describe('periodDates', () => {
  const now = new Date(2027, 0, 15, 10, 30); // 15 Jan 2027

  it('gives local date ranges with the end excluded', () => {
    expect(periodDates('this_month', now)).toEqual({ from: '2027-01-01', to: '2027-02-01' });
    expect(periodDates('last_month', now)).toEqual({ from: '2026-12-01', to: '2027-01-01' });
    expect(periodDates('last30', now)).toEqual({ from: '2026-12-17', to: '2027-01-16' });
    expect(periodDates('this_year', now)).toEqual({ from: '2027-01-01', to: '2028-01-01' });
    expect(periodDates('last_year', now)).toEqual({ from: '2026-01-01', to: '2027-01-01' });
  });

  it('is null for no period', () => {
    expect(periodDates('', now)).toBeNull();
    expect(periodDates('nope', now)).toBeNull();
  });
});

describe('buildCategoryTree', () => {
  const rows = [
    { id: 'g', parent_id: 'u', name: 'Generator', sort: 22 },
    { id: 'u', parent_id: null, name: 'Utilities', sort: 20 },
    { id: 'r', parent_id: null, name: 'Rent', sort: 10 },
    { id: 'e', parent_id: 'u', name: 'Electricity', sort: 21 },
    { id: 'x', parent_id: 'missing', name: 'Orphan', sort: 5 },
  ];

  it('orders parents before children, by sort', () => {
    const tree = buildCategoryTree(rows);
    expect(tree.map((c) => [c.name, c.depth])).toEqual([
      ['Orphan', 0],
      ['Rent', 0],
      ['Utilities', 0],
      ['Electricity', 1],
      ['Generator', 1],
    ]);
    expect(tree.find((c) => c.id === 'g')).toMatchObject({
      path: 'Utilities › Generator',
      path_ids: ['u', 'g'],
    });
  });

  it('labels the path in the reader’s language', () => {
    const tree = buildCategoryTree(rows, (name) => name.toUpperCase());
    expect(tree.find((c) => c.id === 'e').path).toBe('UTILITIES › ELECTRICITY');
  });

  it('finds a category with its subcategories', () => {
    const tree = buildCategoryTree(rows);
    expect(categoryWithDescendants(tree, 'u').sort()).toEqual(['e', 'g', 'u']);
    expect(categoryWithDescendants(tree, 'r')).toEqual(['r']);
    expect(categoryWithDescendants(tree, '')).toEqual([]);
  });

  it('never loops', () => {
    const loop = [
      { id: 'a', parent_id: 'b', name: 'A' },
      { id: 'b', parent_id: 'a', name: 'B' },
    ];
    expect(buildCategoryTree(loop)).toEqual([]);
  });
});

describe('amounts', () => {
  const usd = { code: 'USD', rate: 1, decimals: 2 };
  const lbp = { code: 'LBP', rate: 89500, decimals: 0 };

  it('converts at today’s rates', () => {
    expect(convertAmount(100, usd, lbp)).toBe(8950000);
    expect(convertAmount(8950000, lbp, usd)).toBe(100);
    expect(convertAmount(1000000, lbp, usd)).toBe(11.17);
    expect(convertAmount(5, usd, usd)).toBe(5);
    expect(convertAmount(5, usd, { code: 'EUR' })).toBeNull();
  });

  it('gives the base amount', () => {
    expect(toBase(100, 4)).toBe(25);
    expect(toBase(1000000, 89500)).toBe(11.17);
    expect(toBase(0, 4)).toBeNull();
  });
});

describe('displayStatus', () => {
  it('shows unpaid expenses past their due date as overdue', () => {
    expect(displayStatus({ status: 'unpaid', overdue: true })).toBe('overdue');
    expect(displayStatus({ status: 'unpaid', overdue: false })).toBe('unpaid');
    expect(displayStatus({ status: 'paid', overdue: false })).toBe('paid');
  });
});

describe('receiptPath', () => {
  it('puts the file in the expense’s folder with its extension', () => {
    expect(receiptPath('e1', 'Bill.JPG', 'r1')).toBe('e1/r1.jpg');
    expect(receiptPath('e1', 'scan.pdf', 'r1')).toBe('e1/r1.pdf');
    expect(receiptPath('e1', 'noext', 'r1')).toBe('e1/r1');
  });
});
