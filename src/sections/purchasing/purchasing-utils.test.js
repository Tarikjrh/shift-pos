import { it, expect, describe } from 'vitest';

import {
  orderTotals,
  toBaseAmount,
  roundUpToPack,
  receivingLines,
  groupBySupplier,
  defaultUnitCost,
} from './purchasing-utils';

describe('order totals', () => {
  it('adds lines in the order currency and converts to the base currency', () => {
    expect(
      orderTotals(
        [
          { quantity: '10', unit_cost: '8' },
          { quantity: 5, unit_cost: 30 },
        ],
        2
      )
    ).toEqual({ total: 230, totalBase: 115, valid: true });
  });

  it('flags unusable lines', () => {
    expect(orderTotals([{ quantity: '', unit_cost: '1' }], 1).valid).toBe(false);
    expect(orderTotals([{ quantity: '1', unit_cost: '-1' }], 1).valid).toBe(false);
  });

  it('converts LBP at the rate', () => {
    expect(toBaseAmount(895000, 89500)).toBe(10);
    expect(toBaseAmount(10, 0)).toBeNull();
  });
});

describe('defaultUnitCost', () => {
  it('uses the supplier last cost in the same currency', () => {
    expect(
      defaultUnitCost({
        lastCost: '12',
        lastCostCurrency: 'LBP',
        orderCurrency: 'LBP',
        variantCostBase: 5,
        rate: 89500,
      })
    ).toBe(12);
  });

  it('otherwise converts the item cost', () => {
    expect(
      defaultUnitCost({
        lastCost: 12,
        lastCostCurrency: 'USD',
        orderCurrency: 'LBP',
        variantCostBase: 2.5,
        rate: 89500,
      })
    ).toBe(223750);
    expect(defaultUnitCost({ orderCurrency: 'USD' })).toBeNull();
  });
});

describe('roundUpToPack', () => {
  it('rounds up to whole packs', () => {
    expect(roundUpToPack(12, 5)).toBe(15);
    expect(roundUpToPack(10, 5)).toBe(10);
    expect(roundUpToPack(3, 1)).toBe(3);
    expect(roundUpToPack(0, 6)).toBe(6);
  });
});

describe('receivingLines', () => {
  const items = [
    { id: 'a', quantity_remaining: '4', unit_cost: '8' },
    { id: 'b', quantity_remaining: '2', unit_cost: '30' },
  ];

  it('defaults to what is still expected', () => {
    expect(receivingLines(items, {})).toEqual({
      lines: [
        { item_id: 'a', quantity: 4 },
        { item_id: 'b', quantity: 2 },
      ],
      units: 6,
      valid: true,
      costChanged: false,
    });
  });

  it('leaves out lines received as 0 and keeps changed costs', () => {
    const result = receivingLines(items, {
      a: { quantity: '0' },
      b: { quantity: '1', unit_cost: '28' },
    });
    expect(result.lines).toEqual([{ item_id: 'b', quantity: 1, unit_cost: 28 }]);
    expect(result.costChanged).toBe(true);
  });

  it('is invalid with nothing to receive or a bad number', () => {
    expect(receivingLines(items, { a: { quantity: '0' }, b: { quantity: '0' } }).valid).toBe(false);
    expect(receivingLines(items, { a: { quantity: 'x' } }).valid).toBe(false);
  });

  it('ignores an unchanged cost', () => {
    expect(receivingLines(items, { a: { unit_cost: '8' } }).costChanged).toBe(false);
  });
});

describe('groupBySupplier', () => {
  it('groups by supplier name, items without a supplier last', () => {
    const groups = groupBySupplier([
      { variant_id: '1', supplier_id: null },
      { variant_id: '2', supplier_id: 's2', supplier_name: 'Zed' },
      { variant_id: '3', supplier_id: 's1', supplier_name: 'Acme' },
      { variant_id: '4', supplier_id: 's2', supplier_name: 'Zed' },
    ]);
    expect(groups.map((g) => g.supplierName)).toEqual(['Acme', 'Zed', null]);
    expect(groups[1].rows.map((r) => r.variant_id)).toEqual(['2', '4']);
  });
});
