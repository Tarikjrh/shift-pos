import { it, expect, describe } from 'vitest';

import { saleChanges, periodRange, describeChange } from './sale-utils';

describe('periodRange', () => {
  const now = new Date(2026, 11, 21, 15, 30); // 21 Dec 2026, local time

  it('covers whole days, the end excluded', () => {
    expect(periodRange('today', now)).toEqual({
      from: new Date(2026, 11, 21).toISOString(),
      to: new Date(2026, 11, 22).toISOString(),
    });
    expect(periodRange('yesterday', now).from).toBe(new Date(2026, 11, 20).toISOString());
    expect(periodRange('last7', now).from).toBe(new Date(2026, 11, 15).toISOString());
  });

  it('handles months, across the year', () => {
    expect(periodRange('this_month', now)).toEqual({
      from: new Date(2026, 11, 1).toISOString(),
      to: new Date(2027, 0, 1).toISOString(),
    });
    expect(periodRange('last_month', new Date(2027, 0, 5)).from).toBe(
      new Date(2026, 11, 1).toISOString()
    );
  });

  it('returns null for no period', () => {
    expect(periodRange('')).toBeNull();
  });
});

describe('describeChange', () => {
  it('says what changed', () => {
    expect(describeChange({ field: 'client', from: null, to: { name: 'Mona' } })).toBe(
      'Client: walk-in → Mona'
    );
    expect(
      describeChange({ field: 'seller', item: 'Oil', from: { name: 'Ali' }, to: { name: 'Rita' } })
    ).toBe('Oil: sold by Ali → Rita');
    expect(
      describeChange({
        field: 'payment',
        currency: 'USD',
        from: { method: 'cash', reference: null },
        to: { method: 'card', reference: 'T-1' },
      })
    ).toBe('USD payment: Cash → Card (ref T-1)');
    expect(describeChange({ field: 'note', from: 'a', to: null })).toBe('Note removed');
  });
});

describe('saleChanges', () => {
  const detail = {
    sale: { client_id: null, note: 'gift' },
    items: [
      { id: 'l1', staff_id: 's1' },
      { id: 'l2', staff_id: 's1' },
    ],
    payments: [{ id: 'p1', method: 'cash', reference: null }],
  };

  it('keeps only what differs', () => {
    expect(
      saleChanges(detail, {
        clientId: null,
        note: ' gift ',
        sellers: { l1: 's1', l2: 's2' },
        payments: { p1: { method: 'cash', reference: '' } },
      })
    ).toEqual({ lines: [{ id: 'l2', staff_id: 's2' }] });
  });

  it('collects client, note and payment changes', () => {
    expect(
      saleChanges(detail, {
        clientId: 'c1',
        note: '',
        sellers: {},
        payments: { p1: { method: 'card', reference: ' T-9 ' } },
      })
    ).toEqual({
      client_id: 'c1',
      note: null,
      payments: [{ id: 'p1', method: 'card', reference: 'T-9' }],
    });
  });
});
