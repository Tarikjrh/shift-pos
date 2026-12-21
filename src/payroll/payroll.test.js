import { it, expect, describe } from 'vitest';

import {
  payLine,
  splitPay,
  weekStart,
  resolveRule,
  splitErrors,
  formatMinutes,
  monthFraction,
  splitOvertime,
  lineCommission,
  commissionShare,
} from './payroll';

// Same numbers as supabase/tests/database/85_staff_payroll.test.sql.

describe('splitOvertime', () => {
  it('per day', () => {
    expect(
      splitOvertime(
        [
          { date: '2020-02-03', minutes: 480 },
          { date: '2020-02-04', minutes: 600 },
        ],
        { period: 'day', afterHours: 8 }
      )
    ).toEqual({ regular: 960, overtime: 120 });
  });

  it('per week, under the threshold', () => {
    expect(
      splitOvertime(
        [
          { date: '2020-02-03', minutes: 480 },
          { date: '2020-02-04', minutes: 600 },
        ],
        { period: 'week', afterHours: 40 }
      )
    ).toEqual({ regular: 1080, overtime: 0 });
  });

  it('weeks run Monday to Sunday', () => {
    expect(weekStart('2020-02-07')).toBe('2020-02-03');
    expect(weekStart('2020-02-09')).toBe('2020-02-03');
    expect(weekStart('2020-02-10')).toBe('2020-02-10');
    expect(
      splitOvertime(
        [
          { date: '2020-02-07', minutes: 600 },
          { date: '2020-02-10', minutes: 600 },
        ],
        { period: 'week', afterHours: 8 }
      )
    ).toEqual({ regular: 960, overtime: 240 });
  });

  it('formats minutes', () => {
    expect(formatMinutes(600)).toBe('10h');
    expect(formatMinutes(570)).toBe('9h 30m');
    expect(formatMinutes(45)).toBe('45m');
  });
});

describe('commissions', () => {
  it('a % of the line before tax', () => {
    // 3 shampoos at 11.10, 10% VAT included (3.03): 10% of 30.27
    expect(
      lineCommission({ rateType: 'percent', rate: 10, quantity: 3, total: 33.3, taxAmount: 3.03 })
    ).toBe(3.03);
    // a mask at 20.00 (1.82 VAT), 5%
    expect(
      lineCommission({ rateType: 'percent', rate: 5, quantity: 1, total: 20, taxAmount: 1.82 })
    ).toBe(0.91);
  });

  it('a fixed amount per item', () => {
    expect(
      lineCommission({ rateType: 'fixed', rate: 2, quantity: 2, total: 50, taxAmount: 4.55 })
    ).toBe(4);
  });

  it('refunds take it back by quantity; the last units take the rest', () => {
    expect(commissionShare(3.03, 1, 3)).toBe(1.01);
    expect(commissionShare(2.02, 2, 2)).toBe(2.02);
    expect(commissionShare(4, 1, 2)).toBe(2);
    expect(commissionShare(4, 1, 0)).toBe(0);
  });

  it('resolves product > category (nearest) > staff > default', () => {
    const rules = [
      { id: 'cat', scope: 'category', category_id: 'hair', rate_type: 'percent', rate: 10 },
      { id: 'prod', scope: 'product', product_id: 'oil', rate_type: 'fixed', rate: 2 },
      { id: 'staff', scope: 'staff', staff_id: 'bea', rate_type: 'percent', rate: 5 },
      { id: 'def', scope: 'default', rate_type: 'percent', rate: 1 },
    ];
    expect(
      resolveRule(rules, { productId: 'oil', categoryPath: ['hair'], staffId: 'bea' }).id
    ).toBe('prod');
    expect(
      resolveRule(rules, { productId: 'shampoo', categoryPath: ['color', 'hair'], staffId: 'bea' })
        .id
    ).toBe('cat');
    expect(resolveRule(rules, { productId: 'mask', staffId: 'bea' }).id).toBe('staff');
    expect(resolveRule(rules, { productId: 'mask', staffId: 'alice' }).id).toBe('def');
    expect(resolveRule(rules.slice(0, 3), { productId: 'mask', staffId: 'alice' })).toBe(null);
  });
});

describe('pay', () => {
  it('month fractions', () => {
    expect(monthFraction('2020-02-01', '2020-02-29')).toBe(1);
    expect(monthFraction('2026-12-01', '2026-12-15')).toBe(0.483871);
    expect(monthFraction('2026-11-16', '2026-12-15')).toBe(0.983871);
  });

  it('hourly: 16h at 5.00 + 2h overtime at 7.50 + 10 bonus - 10 advance', () => {
    expect(
      payLine({
        payType: 'hourly',
        hourlyRate: 5,
        multiplier: 1.5,
        regularMinutes: 960,
        overtimeMinutes: 120,
        bonuses: 10,
        advances: 10,
      })
    ).toEqual({
      basePay: 0,
      hoursPay: 80,
      overtimeRate: 7.5,
      overtimePay: 15,
      commissions: 0,
      bonuses: 10,
      deductions: 0,
      advances: 10,
      gross: 105,
      net: 95,
    });
  });

  it('salary: 900 + 1.5h overtime at its own rate - 25', () => {
    const line = payLine({
      payType: 'salary',
      salary: 900,
      monthFraction: 1,
      overtimeRate: 6,
      regularMinutes: 480,
      overtimeMinutes: 90,
      deductions: 25,
    });
    expect(line.gross).toBe(909);
    expect(line.net).toBe(884);
    expect(line.hoursPay).toBe(0);
  });

  it('salary pro rata, or set by hand', () => {
    expect(payLine({ payType: 'salary', salary: 900, monthFraction: 0.483871 }).basePay).toBe(
      435.48
    );
    expect(
      payLine({ payType: 'salary', salary: 900, monthFraction: 1, basePayManual: 450 }).basePay
    ).toBe(450);
  });

  it('salaried staff without an overtime rate get no overtime pay', () => {
    expect(
      payLine({ payType: 'salary', salary: 900, monthFraction: 1, overtimeMinutes: 90 }).overtimePay
    ).toBe(0);
  });

  it('commission only', () => {
    expect(payLine({ payType: 'none', commissions: 3.01 }).net).toBe(3.01);
  });

  it('splits the net across currencies (the last part takes the rest)', () => {
    expect(
      splitPay(
        95,
        [
          { currency: 'USD', percent: 50 },
          { currency: 'ZZP', percent: 50 },
        ],
        { rates: { USD: 1, ZZP: 89500 }, currencyDecimals: { USD: 2, ZZP: 0 } }
      )
    ).toEqual([
      { currency: 'USD', percent: 50, amountBase: 47.5, rate: 1, amount: 47.5 },
      { currency: 'ZZP', percent: 50, amountBase: 47.5, rate: 89500, amount: 4251250 },
    ]);
    const thirds = splitPay(
      100,
      [
        { currency: 'USD', percent: 33.33 },
        { currency: 'EUR', percent: 33.33 },
        { currency: 'LBP', percent: 33.34 },
      ],
      { rates: { USD: 1, EUR: 0.9, LBP: 89500 }, currencyDecimals: { LBP: 0 } }
    );
    expect(thirds.map((p) => p.amountBase)).toEqual([33.33, 33.33, 33.34]);
    expect(splitPay(884, [], { rates: { USD: 1 } })).toEqual([
      { currency: 'USD', percent: 100, amountBase: 884, rate: 1, amount: 884 },
    ]);
  });

  it('checks a split', () => {
    expect(splitErrors([])).toEqual([]);
    expect(
      splitErrors([
        { currency: 'USD', percent: 50 },
        { currency: 'LBP', percent: 40 },
      ])
    ).toEqual(['The split adds up to 90%, not 100%.']);
    expect(
      splitErrors([
        { currency: 'USD', percent: 50 },
        { currency: 'USD', percent: 50 },
      ])
    ).toEqual(['USD is listed twice.']);
  });
});
