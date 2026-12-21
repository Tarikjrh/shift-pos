import { it, expect, describe } from 'vitest';

import {
  atSaleRates,
  priceRefund,
  refundShare,
  settleRefund,
  refundableQty,
  refundTenderFor,
  suggestRefundTender,
} from './refund';

// Same numbers as supabase/tests/database/80_sales.test.sql (private.refund_share / refund_sale).
const USD = { code: 'USD', rate: 1, cashRounding: 0.01, decimals: 2, isBase: true };
const TP = { code: 'ZZM', rate: 100000, cashRounding: 5000, decimals: 0, isBase: false };

// sale A: 3 shampoo ($30), a coloring ($30), 3 oil with $0.01 off ($74.99)
const items = [
  { id: 'sh', name: 'zz Sales Shampoo', quantity: 3, total: 30, tax_amount: 0 },
  { id: 'col', name: 'zz Sales Coloring', quantity: 1, total: 30, tax_amount: 0 },
  { id: 'oil', name: 'zz Sales Oil', quantity: 3, total: 74.99, tax_amount: 0 },
];

describe('refundShare', () => {
  it('gives each unit its share and the last units what is left', () => {
    expect(refundShare(74.99, 3, 1, 0, 0)).toBe(25);
    expect(refundShare(74.99, 3, 1, 1, 25)).toBe(25);
    expect(refundShare(74.99, 3, 1, 2, 50)).toBe(24.99);
    expect(refundShare(10, 3, 1, 0, 0)).toBe(3.33);
    expect(refundShare(10, 3, 2, 1, 3.33)).toBe(6.67);
  });

  it('never gives more than what is left of the line', () => {
    expect(refundShare(0.02, 3, 1, 0, 0)).toBe(0.01);
    expect(refundShare(0.02, 3, 1, 1, 0.01)).toBe(0.01);
    expect(refundShare(0.02, 3, 1, 2, 0.02)).toBe(0);
  });
});

describe('priceRefund', () => {
  it('prices the lines picked', () => {
    const r = priceRefund(items, { oil: 1 });
    expect(r.lines).toEqual([{ id: 'oil', quantity: 1, amount: 25, tax: 0 }]);
    expect(r.total).toBe(25);
    expect(r.errors).toEqual([]);
  });

  it('takes what was refunded before into account', () => {
    const after = items.map((i) =>
      i.id === 'oil' ? { ...i, refunded_quantity: 2, refunded_amount: 50 } : i
    );
    expect(refundableQty(after[2])).toBe(1);
    expect(priceRefund(after, { oil: 1 }).total).toBe(24.99);
    expect(priceRefund(after, { oil: 2 }).errors).toEqual(['zz Sales Oil: only 1 left to refund.']);
  });

  it('adds several lines (the rest of sale A: $60)', () => {
    expect(priceRefund(items, { sh: 3, col: 1, oil: 0 }).total).toBe(60);
  });

  it('shares tax the same way', () => {
    const taxed = [{ id: 'x', name: 'X', quantity: 3, total: 11.1, tax_amount: 1.1 }];
    const r = priceRefund(taxed, { x: 1 });
    expect(r.lines[0]).toEqual({ id: 'x', quantity: 1, amount: 3.7, tax: 0.37 });
  });
});

describe('money back', () => {
  const byCode = atSaleRates({ USD, ZZM: TP }, { USD: 1, ZZM: 89500 });

  it("uses the sale's rates", () => {
    expect(byCode.ZZM.rate).toBe(89500);
    expect(atSaleRates({ USD, ZZM: TP }, { USD: 1 }).ZZM.rate).toBe(100000);
  });

  it('rounds cash to the step and accepts the difference', () => {
    // $25 at 89,500 = 2,237,500 -> 2,240,000
    expect(refundTenderFor('cash', 25, byCode.ZZM)).toBe(2240000);
    const s = settleRefund({
      totalBase: 25,
      tenders: [{ method: 'cash', currency: 'ZZM', amount: 2240000 }],
      byCode,
    });
    expect(s.isSettled).toBe(true);
    expect(s.rounding).toBe(0.0279);
  });

  it('refuses too little or too much (by card: to the cent)', () => {
    const under = settleRefund({
      totalBase: 10,
      tenders: [{ method: 'card', currency: 'USD', amount: 9 }],
      byCode,
    });
    expect(under.dueBase).toBe(1);
    const over = settleRefund({
      totalBase: 10,
      tenders: [{ method: 'card', currency: 'USD', amount: 12 }],
      byCode,
    });
    expect(over.overBase).toBe(2);
  });

  it('suggests how the customer paid the most, without cash when no till can pay it', () => {
    const payments = [
      { method: 'cash', currency: 'USD', amount_base: 100 },
      { method: 'card', currency: 'ZZM', amount_base: 34.97 },
    ];
    expect(suggestRefundTender(payments)).toEqual({ method: 'cash', currency: 'USD' });
    expect(suggestRefundTender(payments, { cashAllowed: false })).toEqual({
      method: 'card',
      currency: 'ZZM',
    });
    expect(suggestRefundTender([], { cashAllowed: false })).toEqual({
      method: 'card',
      currency: 'USD',
    });
  });
});
