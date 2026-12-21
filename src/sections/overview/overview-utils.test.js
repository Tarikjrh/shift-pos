import { it, expect, describe } from 'vitest';

import { plural, daysChart, hoursChart, averageTicket, percentChange } from './overview-utils';

describe('dashboard helpers', () => {
  it('percent change against yesterday', () => {
    expect(percentChange(50.97, 40)).toBe(27.4);
    expect(percentChange(20, 40)).toBe(-50);
    expect(percentChange(20, 0)).toBeNull();
  });

  it('average sale', () => {
    expect(averageTicket(50.97, 2)).toBe(25.49);
    expect(averageTicket(10, 0)).toBe(0);
  });

  it('days chart labels', () => {
    expect(
      daysChart([
        { day: '2026-12-08', net: 0 },
        { day: '2026-12-21', net: '64.1' },
      ])
    ).toEqual({
      categories: ['8 Dec', '21 Dec'],
      data: [0, 64.1],
    });
  });

  it('hours: business hours, widened to any hour with sales', () => {
    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, net: hour === 0 ? 35.1 : 0 }));
    const chart = hoursChart(hours);
    expect(chart.categories[0]).toBe('00:00');
    expect(chart.categories.at(-1)).toBe('18:00');
    expect(chart.data[0]).toBe(35.1);
    expect(hoursChart(hours.map((h) => ({ ...h, net: 0 }))).categories).toHaveLength(10);
  });

  it('plurals', () => {
    expect(plural(1, 'refund')).toBe('1 refund');
    expect(plural(0, 'sale')).toBe('0 sales');
    expect(plural('3', 'item')).toBe('3 items');
  });
});
