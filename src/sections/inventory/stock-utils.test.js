import { it, expect, describe } from 'vitest';

import {
  parseQty,
  formatQty,
  countProgress,
  receiveSummary,
  formatSignedQty,
  previewAdjustment,
  locationFilterDef,
  allowsNegativeStock,
  negativeStockNotice,
  hasDuplicateVariants,
  resolveLocationFilter,
} from './stock-utils';

describe('quantities', () => {
  it('formats without trailing zeros', () => {
    expect(formatQty('12.0000')).toBe('12');
    expect(formatQty(2.5)).toBe('2.5');
    expect(formatQty(1234.125)).toBe('1,234.125');
    expect(formatQty(null)).toBe('—');
    expect(formatQty('abc')).toBe('—');
  });

  it('shows the sign of a movement', () => {
    expect(formatSignedQty(3)).toBe('+3');
    expect(formatSignedQty('-2.5')).toBe('−2.5');
    expect(formatSignedQty(0)).toBe('0');
  });

  it('parses typed quantities', () => {
    expect(parseQty('3')).toBe(3);
    expect(parseQty(' 2,5 ')).toBe(2.5);
    expect(parseQty('.5')).toBe(0.5);
    expect(parseQty('-4')).toBe(-4);
    expect(parseQty('0.123456')).toBe(0.1235);
    expect(parseQty('')).toBeNull();
    expect(parseQty('1e3')).toBeNull();
    expect(parseQty('two')).toBeNull();
    expect(parseQty(null)).toBeNull();
  });
});

describe('negative stock rule', () => {
  it('uses the location override, else the business setting', () => {
    expect(
      allowsNegativeStock({ allow_negative_stock: false }, { allow_negative_stock: true })
    ).toBe(true);
    expect(
      allowsNegativeStock({ allow_negative_stock: true }, { allow_negative_stock: false })
    ).toBe(false);
    expect(
      allowsNegativeStock({ allow_negative_stock: true }, { allow_negative_stock: null })
    ).toBe(true);
    expect(allowsNegativeStock(undefined, undefined)).toBe(false);
  });

  it('warns when allowed and refuses when not', () => {
    expect(negativeStockNotice(0, false)).toBeNull();
    expect(negativeStockNotice(3, false)).toBeNull();
    expect(negativeStockNotice(-2, true).severity).toBe('warning');
    expect(negativeStockNotice(-2, false).severity).toBe('error');
  });
});

describe('previewAdjustment', () => {
  it('adds, removes or sets', () => {
    expect(previewAdjustment({ onHand: 5, mode: 'add', value: '3' })).toEqual({
      delta: 3,
      after: 8,
    });
    expect(previewAdjustment({ onHand: 5, mode: 'remove', value: '7' })).toEqual({
      delta: -7,
      after: -2,
    });
    expect(previewAdjustment({ onHand: '5.5', mode: 'set', value: '2' })).toEqual({
      delta: -3.5,
      after: 2,
    });
  });

  it('treats unknown stock as 0 and ignores unusable input', () => {
    expect(previewAdjustment({ onHand: null, mode: 'add', value: '1' })).toEqual({
      delta: 1,
      after: 1,
    });
    expect(previewAdjustment({ onHand: 5, mode: 'add', value: '' })).toBeNull();
    expect(previewAdjustment({ onHand: 5, mode: 'set', value: '-1' })).toBeNull();
  });
});

describe('receiveSummary', () => {
  const items = [
    { id: 'a', quantity: '4' },
    { id: 'b', quantity: '2' },
    { id: 'c', quantity: '1' },
  ];

  it('counts blank lines as arrived in full', () => {
    expect(receiveSummary(items, {})).toMatchObject({
      discrepancies: 0,
      missing: 0,
      extra: 0,
      valid: true,
    });
  });

  it('reports missing and extra units', () => {
    const summary = receiveSummary(items, { a: '3', b: '2', c: '2' });
    expect(summary).toMatchObject({ discrepancies: 2, missing: 1, extra: 1, valid: true });
    expect(summary.lines[0]).toEqual({ id: 'a', sent: 4, received: 3, difference: -1 });
  });

  it('flags quantities that are not numbers', () => {
    expect(receiveSummary(items, { a: 'x' }).valid).toBe(false);
    expect(receiveSummary(items, { a: '-1' }).valid).toBe(false);
  });
});

describe('documents', () => {
  it('finds an item listed twice', () => {
    expect(hasDuplicateVariants([{ variant_id: 'a' }, { variant_id: 'b' }])).toBe(false);
    expect(hasDuplicateVariants([{ variant_id: 'a' }, { variant_id: 'a' }])).toBe(true);
  });

  it('measures count progress', () => {
    expect(countProgress({ item_count: 8, counted_count: 2 })).toEqual({
      counted: 2,
      total: 8,
      percent: 25,
    });
    expect(countProgress({ item_count: 0, counted_count: 0 }).percent).toBe(0);
  });
});

describe('location filter', () => {
  const A = { id: 'a', name: 'Downtown' };
  const B = { id: 'b', name: 'Warehouse' };

  it('defaults to the working location', () => {
    expect(resolveLocationFilter('', 'a')).toBe('a');
    expect(resolveLocationFilter('b', 'a')).toBe('b');
    expect(resolveLocationFilter('all', 'a')).toBeNull();
    expect(resolveLocationFilter('', null)).toBeNull();
  });

  it('offers every location and "all"', () => {
    const def = locationFilterDef({ locations: [A, B], working: A });
    expect(def.allLabel).toBe('Working location · Downtown');
    expect(def.options).toEqual([
      { value: 'a', label: 'Downtown' },
      { value: 'b', label: 'Warehouse' },
      { value: 'all', label: 'All locations' },
    ]);
    expect(locationFilterDef({ locations: [A], working: A }).options).toEqual([
      { value: 'a', label: 'Downtown' },
    ]);
  });
});
