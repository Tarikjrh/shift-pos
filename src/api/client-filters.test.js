import { it, expect, describe } from 'vitest';

import {
  startOfDayIso,
  parseFilterNumber,
  applyClientFilters,
  clientFilterConditions,
} from './client-filters';

const TAG = '0a1b2c3d-0000-4000-8000-000000000001';

describe('clientFilterConditions', () => {
  it('hides deleted clients by default', () => {
    expect(clientFilterConditions({})).toEqual([{ op: 'live' }]);
  });

  it('shows the bin for status=deleted', () => {
    expect(clientFilterConditions({ status: 'deleted' })).toEqual([{ op: 'deleted' }]);
  });

  it('filters by tag, consent and birthday month', () => {
    expect(clientFilterConditions({ tag: TAG, consent: 'whatsapp', month: '3' })).toEqual([
      { op: 'live' },
      { op: 'contains', column: 'tag_ids', value: [TAG] },
      { op: 'eq', column: 'whatsapp_consent', value: true },
      { op: 'eq', column: 'birth_month', value: 3 },
    ]);
  });

  it('any / no consent', () => {
    expect(clientFilterConditions({ consent: 'any' })[1]).toEqual({
      op: 'or',
      value: 'sms_consent.is.true,whatsapp_consent.is.true,email_consent.is.true',
    });
    expect(clientFilterConditions({ consent: 'none' }).slice(1)).toEqual([
      { op: 'eq', column: 'sms_consent', value: false },
      { op: 'eq', column: 'whatsapp_consent', value: false },
      { op: 'eq', column: 'email_consent', value: false },
    ]);
  });

  it('stats ranges are inclusive; visits are whole numbers', () => {
    expect(
      clientFilterConditions({
        spent_min: '500',
        spent_max: '1000.5',
        visits_min: '2.7',
        visits_max: '0',
      }).slice(1)
    ).toEqual([
      { op: 'gte', column: 'total_spent', value: 500 },
      { op: 'lte', column: 'total_spent', value: 1000.5 },
      { op: 'gte', column: 'visit_count', value: 2 },
      { op: 'lte', column: 'visit_count', value: 0 },
    ]);
  });

  it('last visit dates use the start of the local day', () => {
    const [, after, before] = clientFilterConditions({
      last_after: '2026-03-01',
      last_before: '2026-04-01',
    });
    expect(after).toEqual({
      op: 'gte',
      column: 'last_visit_at',
      value: new Date(2026, 2, 1).toISOString(),
    });
    expect(before).toEqual({
      op: 'lt',
      column: 'last_visit_at',
      value: new Date(2026, 3, 1).toISOString(),
    });
  });

  it('skips bad values instead of sending them', () => {
    expect(
      clientFilterConditions({
        tag: 'not-a-uuid',
        consent: 'fax',
        month: '13',
        spent_min: 'abc',
        visits_max: '-1',
        last_after: '2026-02-30',
        last_before: 'yesterday',
      })
    ).toEqual([{ op: 'live' }]);
  });
});

describe('parseFilterNumber / startOfDayIso', () => {
  it('parses numbers', () => {
    expect(parseFilterNumber('')).toBeNull();
    expect(parseFilterNumber('0')).toBe(0);
    expect(parseFilterNumber('3.9', { integer: true })).toBe(3);
  });
  it('rejects impossible dates', () => {
    expect(startOfDayIso('2026-02-29')).toBeNull();
    expect(startOfDayIso('2028-02-29')).toBe(new Date(2028, 1, 29).toISOString());
  });
});

describe('applyClientFilters', () => {
  it('calls the matching query methods', () => {
    const calls = [];
    const query = new Proxy(
      {},
      {
        get:
          (_t, method) =>
          (...args) => {
            calls.push([method, ...args]);
            return query;
          },
      }
    );
    applyClientFilters(query, { tag: TAG, consent: 'any', spent_min: '10' });
    expect(calls).toEqual([
      ['is', 'deleted_at', null],
      ['contains', 'tag_ids', [TAG]],
      ['or', 'sms_consent.is.true,whatsapp_consent.is.true,email_consent.is.true'],
      ['gte', 'total_spent', 10],
    ]);
  });
});
