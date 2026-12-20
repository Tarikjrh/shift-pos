import { it, expect, describe } from 'vitest';

import {
  toBase,
  roundTo,
  fromBase,
  cashAmount,
  formatMoney,
  roundToStep,
  paymentBalance,
  currencyFromRow,
} from './money';

const USD = { code: 'USD', symbol: '$', decimals: 2, cashRounding: 0.01, isBase: true, rate: 1 };
const LBP = {
  code: 'LBP',
  symbol: 'LBP',
  decimals: 0,
  cashRounding: 5000,
  isBase: false,
  rate: 89500,
};

describe('roundTo', () => {
  it('rounds half away from zero without float artifacts', () => {
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(2.675, 2)).toBe(2.68);
    expect(roundTo(-1.005, 2)).toBe(-1.01);
    expect(roundTo(0.1 + 0.2, 2)).toBe(0.3);
  });

  it('never returns -0 or NaN', () => {
    expect(Object.is(roundTo(-0.001, 2), 0)).toBe(true);
    expect(roundTo(Number.NaN, 2)).toBe(0);
  });
});

describe('roundToStep', () => {
  it('rounds LBP cash to 5,000', () => {
    expect(roundToStep(313250, 5000)).toBe(315000);
    expect(roundToStep(312499, 5000)).toBe(310000);
    expect(roundToStep(312500, 5000)).toBe(315000);
    expect(roundToStep(311000, 5000, 'up')).toBe(315000);
    expect(roundToStep(314999, 5000, 'down')).toBe(310000);
  });

  it('rounds USD to cents', () => {
    expect(roundToStep(0.969274, 0.01)).toBe(0.97);
    expect(roundToStep(10.005, 0.01)).toBe(10.01);
  });

  it('rounds negatives symmetrically', () => {
    expect(roundToStep(-313250, 5000)).toBe(-315000);
  });
});

describe('conversion', () => {
  it('converts between base and LBP', () => {
    expect(fromBase(3.5, LBP)).toBe(313250);
    expect(toBase(89500, LBP)).toBe(1);
    expect(toBase(400000, LBP)).toBe(4.469274);
    expect(fromBase(12.345, USD)).toBe(12.35);
  });

  it('gives the cash amount in each currency', () => {
    expect(cashAmount(3.5, LBP)).toBe(315000);
    expect(cashAmount(3.5, USD)).toBe(3.5);
  });
});

describe('paymentBalance: the PLAN.md §8 example', () => {
  const total = 23.5;

  it('nothing paid: full amount due in both currencies', () => {
    const b = paymentBalance(total, [], [USD, LBP]);
    expect(b.isPaid).toBe(false);
    expect(b.due).toEqual({ USD: 23.5, LBP: 2105000 }); // 2,103,250 -> 2,105,000
  });

  it('$20 paid: $3.50 / 315,000 LBP left', () => {
    const b = paymentBalance(total, [{ amount: 20, currency: USD }], [USD, LBP]);
    expect(b.remainingBase).toBe(3.5);
    expect(b.due).toEqual({ USD: 3.5, LBP: 315000 });
    expect(b.isPaid).toBe(false);
  });

  it('then 400,000 LBP: paid, change 85,000 LBP or $0.97', () => {
    const b = paymentBalance(
      total,
      [
        { amount: 20, currency: USD },
        { amount: 400000, currency: LBP },
      ],
      [USD, LBP]
    );
    expect(b.isPaid).toBe(true);
    expect(b.remainingBase).toBe(0);
    expect(b.change).toEqual({ USD: 0.97, LBP: 85000 });
  });

  it('exact payment: paid, no change', () => {
    const b = paymentBalance(total, [{ amount: 23.5, currency: USD }], [USD, LBP]);
    expect(b.isPaid).toBe(true);
    expect(b.change).toEqual({ USD: 0, LBP: 0 });
  });

  it('paying the rounded LBP amount counts as paid', () => {
    const b = paymentBalance(3.5, [{ amount: 315000, currency: LBP }], [USD, LBP]);
    expect(b.isPaid).toBe(true);
    // 1,750 LBP overpaid by rounding: less than one cash step, so no change in LBP
    expect(b.change.LBP).toBe(0);
  });

  it('a few LBP short of the total still shows a small USD balance', () => {
    const b = paymentBalance(3.5, [{ amount: 310000, currency: LBP }], [USD, LBP]);
    expect(b.isPaid).toBe(false);
    expect(b.due.USD).toBe(0.04);
    expect(b.due.LBP).toBe(5000);
  });
});

describe('formatMoney', () => {
  it('formats USD and LBP', () => {
    expect(formatMoney(1234.5, USD)).toBe('$1,234.50');
    expect(formatMoney(895000, LBP).replace(/\s/g, ' ')).toBe('LBP 895,000');
  });
});

describe('currencyFromRow', () => {
  it('maps a current_exchange_rates row', () => {
    expect(
      currencyFromRow({
        code: 'LBP',
        name: 'Lebanese Pound',
        symbol: 'LBP',
        decimals: 0,
        cash_rounding: '5000.0000',
        is_base: false,
        rate: '89500.000000',
        effective_from: '2026-12-20T10:00:00Z',
      })
    ).toMatchObject({ code: 'LBP', cashRounding: 5000, rate: 89500, isBase: false });
  });
});
