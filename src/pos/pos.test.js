import { it, expect, describe } from 'vitest';

import { priceCart, salePayload, requiredApprovals } from './cart';
import { dueIn, settle, exactIn, changeIn, tenderFor } from './payment';

// Same numbers as supabase/tests/database/75_pos.test.sql (private.price_sale / complete_sale).
const SHAMPOO = { variantId: 'sh', listPrice: 10, taxRate: 11 };
const COMB = { variantId: 'comb', listPrice: 13.5, taxRate: 11 };

const USD = { code: 'USD', rate: 1, cashRounding: 0.01, decimals: 2, isBase: true };
const LBP = { code: 'LBP', rate: 89500, cashRounding: 5000, decimals: 0, isBase: false };
const byCode = { USD, LBP };

describe('priceCart', () => {
  it('adds lines at the location price', () => {
    const priced = priceCart({
      items: [
        { ...SHAMPOO, quantity: 2 },
        { variantId: 'oil', listPrice: 22, quantity: 1 },
      ],
    });
    expect(priced.total).toBe(42);
    expect(priced.subtotal).toBe(42);
    expect(priced.itemCount).toBe(3);
    expect(priced.hasDiscount).toBe(false);
  });

  it('shares a cart discount in proportion after line discounts', () => {
    const priced = priceCart({
      items: [
        { ...SHAMPOO, quantity: 1, discountType: 'percent', discountValue: 10 },
        { ...COMB, quantity: 1 },
      ],
      cartDiscount: { type: 'amount', value: 5 },
    });
    expect(priced.lines.map((l) => [l.lineDiscount, l.cartDiscount, l.total])).toEqual([
      [1, 2, 7],
      [0, 3, 10.5],
    ]);
    expect(priced.discountTotal).toBe(6);
    expect(priced.total).toBe(17.5);
    expect(priced.maxDiscountPercent).toBe(30);
  });

  it('gives the rounding of a shared discount to the last line', () => {
    const priced = priceCart({
      items: [1, 2, 3].map((n) => ({ variantId: `v${n}`, listPrice: 1, quantity: 1 })),
      cartDiscount: { type: 'amount', value: 1 },
    });
    expect(priced.lines.map((l) => l.cartDiscount)).toEqual([0.33, 0.33, 0.34]);
    expect(priced.total).toBe(2);
  });

  it('tax included in prices', () => {
    const priced = priceCart({ items: [{ ...SHAMPOO, quantity: 1 }], taxEnabled: true });
    expect(priced.taxTotal).toBe(0.99);
    expect(priced.total).toBe(10);
  });

  it('tax added to prices', () => {
    const priced = priceCart({
      items: [{ ...SHAMPOO, quantity: 1 }],
      taxEnabled: true,
      pricesIncludeTax: false,
    });
    expect(priced.taxTotal).toBe(1.1);
    expect(priced.total).toBe(11.1);
  });

  it('ignores tax rates when tax is off', () => {
    expect(priceCart({ items: [{ ...SHAMPOO, quantity: 1 }] }).taxTotal).toBe(0);
  });

  it('flags a changed price', () => {
    const priced = priceCart({ items: [{ ...SHAMPOO, quantity: 1, unitPrice: 8 }] });
    expect(priced.priceOverridden).toBe(true);
    expect(priced.total).toBe(8);
  });

  it('caps an amount discount at the line', () => {
    const priced = priceCart({
      items: [{ ...SHAMPOO, quantity: 1, discountType: 'amount', discountValue: 50 }],
    });
    expect(priced.total).toBe(0);
  });
});

describe('requiredApprovals', () => {
  const priced = priceCart({
    items: [{ ...SHAMPOO, quantity: 1, unitPrice: 9, discountType: 'percent', discountValue: 20 }],
  });

  it('asks for what the cashier lacks', () => {
    const can = (p) => p === 'pos.discount.apply';
    expect(requiredApprovals(priced, { can, maxDiscountPercent: 10 })).toEqual([
      'pos.discount.override_limit',
      'pos.price.override',
    ]);
  });

  it('nothing within the limit', () => {
    const can = (p) => p !== 'pos.discount.override_limit';
    expect(requiredApprovals(priced, { can, maxDiscountPercent: 20 })).toEqual([]);
  });
});

describe('settle (PLAN.md §8: $23.50 at 89,500)', () => {
  it('$20 + 400,000 LBP, 85,000 LBP back', () => {
    const s = settle({
      totalBase: 23.5,
      payments: [
        { method: 'cash', currency: 'USD', amount: 20 },
        { method: 'cash', currency: 'LBP', amount: 400000 },
      ],
      change: [{ currency: 'LBP', amount: 85000 }],
      byCode,
    });
    expect(s.isSettled).toBe(true);
    expect(s.rounding).toBe(0.0196);
  });

  it('what is still due, in each currency', () => {
    const s = settle({
      totalBase: 23.5,
      payments: [{ method: 'cash', currency: 'USD', amount: 20 }],
      byCode,
    });
    expect(s.dueBase).toBe(3.5);
    expect(dueIn(s.dueBase, LBP)).toBe(315000);
    expect(s.isSettled).toBe(false);
  });

  it('paying the rounded LBP amount settles it', () => {
    const s = settle({
      totalBase: 23.5,
      payments: [
        { method: 'cash', currency: 'USD', amount: 20 },
        { method: 'cash', currency: 'LBP', amount: 315000 },
      ],
      byCode,
    });
    expect(s.isSettled).toBe(true);
  });

  it('overpaid: change is due', () => {
    const s = settle({
      totalBase: 23.5,
      payments: [
        { method: 'cash', currency: 'USD', amount: 20 },
        { method: 'cash', currency: 'LBP', amount: 400000 },
      ],
      byCode,
    });
    expect(s.overBase).toBeCloseTo(0.969274, 5);
    expect(changeIn(s.overBase, LBP)).toBe(85000);
    expect(changeIn(s.overBase, USD)).toBe(0.97);
  });

  it('change is rounded to the nearest step (84,000 -> 85,000)', () => {
    expect(changeIn(84000 / 89500, LBP)).toBe(85000);
    const s = settle({
      totalBase: 18,
      payments: [
        { method: 'cash', currency: 'USD', amount: 10 },
        { method: 'cash', currency: 'LBP', amount: 800000 },
      ],
      change: [{ currency: 'LBP', amount: 85000 }],
      byCode,
    });
    expect(s.isSettled).toBe(true);
    expect(s.rounding).toBe(-0.0112);
  });

  it('no change from a card', () => {
    const s = settle({
      totalBase: 23.5,
      payments: [{ method: 'card', currency: 'USD', amount: 30 }],
      change: [{ currency: 'USD', amount: 6.5 }],
      byCode,
    });
    expect(s.changeFromCash).toBe(false);
    expect(s.isSettled).toBe(false);
  });

  it('card payments must be exact (half a cent)', () => {
    expect(
      settle({
        totalBase: 10,
        payments: [{ method: 'card', currency: 'USD', amount: 9.99 }],
        byCode,
      }).isSettled
    ).toBe(false);
  });
});

describe('exactIn / tenderFor', () => {
  it('card amounts are exact, without float artifacts', () => {
    expect(exactIn(3.5, USD)).toBe(3.5);
    expect(exactIn(1.1, USD)).toBe(1.1);
    expect(exactIn(3.5, LBP)).toBe(313250);
    expect(exactIn(0.333333, USD)).toBe(0.34);
  });
  it('cash is rounded to the cash step', () => {
    expect(tenderFor('cash', 3.5, LBP)).toBe(315000);
    expect(tenderFor('card', 3.5, LBP)).toBe(313250);
  });
});

describe('salePayload', () => {
  it('builds what complete_sale expects', () => {
    const cart = {
      id: 'sale-1',
      client: { id: 'c1' },
      items: [{ variantId: 'sh', quantity: 2, discountType: 'percent', discountValue: 0 }],
      cartDiscount: { type: 'amount', value: 0 },
    };
    const priced = priceCart({ items: [{ ...SHAMPOO, quantity: 2 }] });
    expect(
      salePayload(cart, priced, {
        payments: [{ method: 'cash', currency: 'USD', amount: 20 }],
        change: [{ currency: 'LBP', amount: 0 }],
      })
    ).toEqual({
      id: 'sale-1',
      client_id: 'c1',
      note: null,
      items: [
        {
          variant_id: 'sh',
          quantity: 2,
          unit_price: null,
          discount_type: null,
          discount_value: null,
          staff_id: null,
          note: null,
        },
      ],
      cart_discount: null,
      discount_reason: null,
      payments: [{ method: 'cash', currency: 'USD', amount: 20, reference: null }],
      change: [],
      approvals: {},
      expected_total: 20,
    });
  });
});
