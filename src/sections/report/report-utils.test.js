import { it, expect, describe } from 'vitest';
// eslint-disable-next-line import/no-unresolved
import { readdirSync, readFileSync } from 'node:fs';

import { REPORTS, REPORT_GROUPS, REPORTS_BY_KEY } from './report-defs';
import {
  chartData,
  totalKeys,
  totalValue,
  csvColumns,
  chartParams,
  reportPeriod,
  serverFilters,
  visibleColumns,
  reportFileName,
  describeFilters,
  formatPeriodLabel,
} from './report-utils';

const NOW = new Date(2026, 11, 21, 15, 30); // Monday 21 Dec 2026

describe('the catalogue', () => {
  it('lists the 41 reports the database runs, each in a known group', () => {
    expect(REPORTS).toHaveLength(41);
    const groups = new Set(REPORT_GROUPS.map((g) => g.key));
    REPORTS.forEach((r) => {
      expect(groups.has(r.group)).toBe(true);
      expect(r.columns.length).toBeGreaterThan(0);
    });
    expect(new Set(REPORTS.map((r) => r.key)).size).toBe(41);
  });

  it('matches the reports in private.report_permissions()', () => {
    // the latest definition of private.report_permissions() in the migrations
    const dir = 'supabase/migrations';
    const sql = readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => readFileSync(`${dir}/${f}`, 'utf8'))
      .filter((text) => text.includes('function private.report_permissions()'))
      .pop();
    const start = sql.indexOf('function private.report_permissions()');
    const body = sql.slice(start, sql.indexOf('$$;', start));
    const keys = [...body.matchAll(/^\s+'([a-z_]+)',\s+'\[/gm)].map((m) => m[1]);
    expect(keys.sort()).toEqual(REPORTS.map((r) => r.key).sort());
  });
});

describe('reportPeriod', () => {
  it.each([
    ['today', '2026-12-21', '2026-12-21'],
    ['yesterday', '2026-12-20', '2026-12-20'],
    ['last_7_days', '2026-12-15', '2026-12-21'],
    ['last_30_days', '2026-11-22', '2026-12-21'],
    ['this_month', '2026-12-01', '2026-12-21'],
    ['last_month', '2026-11-01', '2026-11-30'],
    ['this_year', '2026-01-01', '2026-12-21'],
  ])('%s', (key, from, to) => {
    expect(reportPeriod(key, NOW)).toEqual({ from, to });
  });

  it('custom needs both dates in order', () => {
    expect(reportPeriod('custom', NOW, { from: '2026-01-05', to: '2026-01-31' })).toEqual({
      from: '2026-01-05',
      to: '2026-01-31',
    });
    expect(reportPeriod('custom', NOW, { from: '2026-02-01', to: '2026-01-01' })).toBeNull();
    expect(reportPeriod('custom', NOW, { from: '2026-02-01' })).toBeNull();
  });

  it('last month in January is December', () => {
    expect(reportPeriod('last_month', new Date(2027, 0, 10))).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });
});

describe('serverFilters', () => {
  const byDay = REPORTS_BY_KEY.sales_by_period;

  it('defaults: last 30 days by day at the working location', () => {
    expect(serverFilters(byDay, {}, { workingLocationId: 'loc-1', now: NOW })).toEqual({
      from: '2026-11-22',
      to: '2026-12-21',
      group: 'day',
      location_id: 'loc-1',
    });
  });

  it('"all" locations sends no location; other filters pass through', () => {
    expect(
      serverFilters(
        byDay,
        {
          period: 'today',
          location: 'all',
          staff: 's1',
          category: 'c1',
          group: 'month',
          currency: 'LBP',
        },
        { workingLocationId: 'loc-1', now: NOW }
      )
    ).toEqual({
      from: '2026-12-21',
      to: '2026-12-21',
      group: 'month',
      staff_id: 's1',
      category_id: 'c1',
    });
  });

  it('only the filters a report uses', () => {
    expect(
      serverFilters(REPORTS_BY_KEY.lapsed_clients, { staff: 's1', location: 'x' }, { now: NOW })
    ).toEqual({ days: 60 });
    expect(serverFilters(REPORTS_BY_KEY.dead_stock, { days: '180' }, { now: NOW })).toEqual({
      days: 180,
    });
    expect(serverFilters(REPORTS_BY_KEY.tenders, { currency: 'LBP' }, { now: NOW }).currency).toBe(
      'LBP'
    );
  });

  it('waits for a complete custom period', () => {
    expect(serverFilters(byDay, { period: 'custom', from: '2026-12-01' }, { now: NOW })).toBeNull();
  });
});

describe('columns and totals', () => {
  it('cost columns only for people who see costs', () => {
    const def = REPORTS_BY_KEY.dead_stock;
    expect(visibleColumns(def).map((c) => c.key)).not.toContain('value');
    expect(visibleColumns(def, { canCost: true }).map((c) => c.key)).toContain('value');
    const po = REPORTS_BY_KEY.open_purchase_orders;
    expect(visibleColumns(po, { canCost: true }).map((c) => c.key)).not.toContain(
      'outstanding_base'
    );
    expect(visibleColumns(po, { canPurchaseCost: true }).map((c) => c.key)).toContain(
      'outstanding_base'
    );
  });

  it('asks the server for sums, and works out ratios from them', () => {
    const cols = REPORTS_BY_KEY.sales_by_period.columns;
    expect(totalKeys(cols)).toEqual(expect.arrayContaining(['sales', 'net', 'items', 'refunded']));
    const avg = cols.find((c) => c.key === 'avg_ticket');
    expect(totalValue(avg, { net: 50.97, sales: 2 })).toBe(25.49);
    expect(totalValue(avg, { net: 0, sales: 0 })).toBeNull();
    const margin = REPORTS_BY_KEY.profit_by_product.columns.find((c) => c.key === 'margin_pct');
    expect(totalValue(margin, { margin: 32.33, revenue: 46.33 })).toBe(69.78);
    expect(
      totalValue(
        cols.find((c) => c.key === 'net'),
        { net: 12 }
      )
    ).toBe(12);
  });

  it('CSV columns carry key, label and type', () => {
    expect(csvColumns([{ key: 'opened_at', label: 'Opened', type: 'datetime', flex: 1 }])).toEqual([
      { key: 'opened_at', label: 'Opened', type: 'datetime' },
    ]);
  });
});

describe('charts', () => {
  it('time charts keep every period, labelled', () => {
    const rows = [
      { key: '2026-12-20', label: '2026-12-20', net: 0 },
      { key: '2026-12-21', label: '2026-12-21', net: 50.97 },
    ];
    expect(chartData(REPORTS_BY_KEY.sales_by_period, rows)).toEqual({
      categories: ['20 Dec', '21 Dec'],
      series: [{ name: 'Net sales', data: [0, 50.97] }],
    });
  });

  it('adds up rows with the same x (tax per rate within a period)', () => {
    const rows = [
      { period: '2026-12-01', tax_rate: 10, net_tax: 4.64 },
      { period: '2026-12-01', tax_rate: 11, net_tax: 1.1 },
    ];
    expect(chartData(REPORTS_BY_KEY.tax_collected, rows, { group: 'month' })).toEqual({
      categories: ['Dec 2026'],
      series: [{ name: 'Net tax', data: [5.74] }],
    });
  });

  it('donuts drop zero and negative slices', () => {
    const rows = [
      { label: 'Card', net: 7 },
      { label: 'Cash', net: 44 },
      { label: 'Other', net: 0 },
    ];
    expect(chartData(REPORTS_BY_KEY.sales_by_payment_method, rows).categories).toEqual([
      'Card',
      'Cash',
    ]);
  });

  it('rate history: one line per currency, in time order', () => {
    const rows = [
      { currency: 'LBP', rate: 89700, effective_from: '2026-12-21T10:00:00Z' },
      { currency: 'LBP', rate: 89500, effective_from: '2026-12-01T10:00:00Z' },
    ];
    expect(chartData(REPORTS_BY_KEY.rate_history, rows).series).toEqual([
      {
        name: 'LBP',
        data: [
          [Date.parse('2026-12-01T10:00:00Z'), 89500],
          [Date.parse('2026-12-21T10:00:00Z'), 89700],
        ],
      },
    ]);
  });

  it('top charts fetch the best 10 from the server', () => {
    expect(chartParams(REPORTS_BY_KEY.sales_by_product, { from: 'a' })).toEqual({
      filters: { from: 'a' },
      sort: 'net',
      desc: true,
      limit: 10,
    });
    expect(chartParams(REPORTS_BY_KEY.sales_by_period, { from: 'a' }).limit).toBe(1200);
    expect(chartParams(REPORTS_BY_KEY.voids, { from: 'a' })).toBeNull();
  });
});

describe('labels', () => {
  it('formats periods', () => {
    expect(formatPeriodLabel('2026-12-21')).toBe('21 Dec');
    expect(formatPeriodLabel('2026-12-21', 'week')).toBe('Week of 21 Dec');
    expect(formatPeriodLabel('2026-12-01', 'month')).toBe('Dec 2026');
    expect(formatPeriodLabel('09:00')).toBe('09:00');
  });

  it('describes filters for exports', () => {
    expect(
      describeFilters(
        { from: '2026-12-01', to: '2026-12-31', currency: 'LBP' },
        { location: 'hamra' }
      )
    ).toBe('1 Dec 2026 – 31 Dec 2026 · Location: hamra · Currency: LBP');
    expect(describeFilters({ from: '2026-12-21', to: '2026-12-21' })).toBe(
      '21 Dec 2026 · Location: All locations'
    );
    expect(
      reportFileName(REPORTS_BY_KEY.sales_by_period, { from: '2026-12-01', to: '2026-12-31' })
    ).toBe('sales-by-period-2026-12-01-2026-12-31');
  });
});
