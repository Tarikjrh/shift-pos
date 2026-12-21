import { it, expect, describe } from 'vitest';

import {
  datesToIso,
  shiftErrors,
  periodDates,
  formatPeriod,
  shiftMinutes,
  nextRunPeriod,
  payrollCsvRows,
} from './payroll-utils';

describe('periods', () => {
  // a Wednesday
  const now = new Date(2026, 11, 23, 15, 0);

  it('weeks run Monday to Sunday', () => {
    expect(periodDates('this_week', now)).toEqual({ from: '2026-12-21', to: '2026-12-27' });
    expect(periodDates('last_week', now)).toEqual({ from: '2026-12-14', to: '2026-12-20' });
  });

  it('months', () => {
    expect(periodDates('this_month', now)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(periodDates('last_month', now)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('picked dates, when they make sense', () => {
    expect(periodDates('custom', now, { from: '2026-12-01', to: '2026-12-05' })).toEqual({
      from: '2026-12-01',
      to: '2026-12-05',
    });
    expect(periodDates('custom', now, { from: '2026-12-05', to: '2026-12-01' })).toBe(null);
    expect(periodDates('', now)).toBe(null);
  });

  it('dates to instants: the last day is included', () => {
    const range = datesToIso({ from: '2026-12-01', to: '2026-12-31' });
    expect(new Date(range.from).getDate()).toBe(1);
    expect(new Date(range.to).getMonth()).toBe(0);
    expect(datesToIso(null)).toEqual({});
  });

  it('formats periods', () => {
    expect(formatPeriod('2026-12-01', '2026-12-31')).toBe('1 – 31 Dec 2026');
    expect(formatPeriod('2026-11-16', '2026-12-15')).toBe('16 Nov – 15 Dec 2026');
  });
});

describe('next payroll period', () => {
  it('follows the last run to the end of its month', () => {
    expect(nextRunPeriod({ period_end: '2026-11-30' })).toEqual({
      start: '2026-12-01',
      end: '2026-12-31',
    });
    expect(nextRunPeriod({ period_end: '2026-12-15' })).toEqual({
      start: '2026-12-16',
      end: '2026-12-31',
    });
  });

  it('is last month without any run', () => {
    expect(nextRunPeriod(null, new Date(2026, 0, 10))).toEqual({
      start: '2025-12-01',
      end: '2025-12-31',
    });
  });
});

describe('shifts', () => {
  it('worked minutes less breaks', () => {
    expect(
      shiftMinutes({
        clockIn: '2020-02-04T09:00',
        clockOut: '2020-02-04T19:30',
        breaks: [{ start: '2020-02-04T13:00', end: '2020-02-04T13:30' }],
      })
    ).toBe(600);
  });

  it('checks times and breaks', () => {
    expect(shiftErrors({ clockIn: '2020-02-04T09:00', clockOut: '2020-02-04T18:00' })).toEqual([]);
    expect(shiftErrors({ clockIn: '2020-02-04T09:00', clockOut: '2020-02-04T08:00' })).toEqual([
      'Clock-out must be after clock-in.',
    ]);
    expect(
      shiftErrors({
        clockIn: '2020-02-04T09:00',
        clockOut: '2020-02-04T18:00',
        breaks: [{ start: '2020-02-04T08:00', end: '2020-02-04T08:30' }],
      })
    ).toEqual(['Break 1 must be within the shift and end after it starts.']);
    expect(
      shiftErrors({
        clockIn: '2020-02-04T09:00',
        clockOut: '2020-02-04T18:00',
        breaks: [{ start: '2020-02-04T12:00' }],
      })
    ).toEqual(['Break 1: when did it end?']);
    // an open shift may still be on its last break
    expect(
      shiftErrors({ clockIn: '2020-02-04T09:00', breaks: [{ start: '2020-02-04T12:00' }] })
    ).toEqual([]);
  });
});

describe('payroll export', () => {
  it('one row per person and pay currency', () => {
    const rows = payrollCsvRows({
      run: { currency: 'USD' },
      lines: [
        {
          staff_name: 'Alice',
          pay_type: 'hourly',
          regular_minutes: 960,
          overtime_minutes: 120,
          base_pay: 0,
          hours_pay: 80,
          overtime_pay: 15,
          commissions: 0,
          bonuses: 10,
          deductions: 0,
          advances: 10,
          gross: 105,
          net: 95,
          amounts: [
            { currency: 'USD', percent: 50, amount: 47.5, rate: 1 },
            { currency: 'LBP', percent: 50, amount: 4251250, rate: 89500 },
          ],
        },
      ],
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      staff: 'Alice',
      regular_hours: 16,
      overtime_hours: 2,
      net: 95,
    });
    expect(rows[1]).toMatchObject({ pay_currency: 'LBP', pay_amount: 4251250 });
  });
});
