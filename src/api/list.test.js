import { it, expect, describe } from 'vitest';

import { searchFilter, quoteFilterValue } from './list';

describe('searchFilter', () => {
  it('builds an ilike filter over several columns', () => {
    expect(searchFilter(['name', 'email'], ' mona ')).toBe(
      'name.ilike."%mona%",email.ilike."%mona%"'
    );
  });

  it('returns null for an empty search', () => {
    expect(searchFilter(['name'], '   ')).toBeNull();
  });

  it('cannot break out of the filter with commas, parens or quotes', () => {
    expect(searchFilter(['name'], 'a,b)or(x"y')).toBe('name.ilike."%a,b)or(x\\"y%"');
  });

  it('treats % and _ in the search as literal characters', () => {
    // `\%` reaches ilike as a literal %; inside PostgREST's quoted value the backslash is doubled
    expect(searchFilter(['name'], '50%_off')).toBe('name.ilike."%50\\\\%\\\\_off%"');
  });

  it('escapes backslashes', () => {
    expect(quoteFilterValue('a\\b')).toBe('"a\\\\b"');
  });
});

describe('historyArgs', () => {
  const id = '11111111-1111-1111-1111-111111111111';
  const v1 = '22222222-2222-2222-2222-222222222222';

  it('covers the record and its related rows, with paging', async () => {
    const { historyArgs } = await import('./audit');
    expect(
      historyArgs({
        table: 'products',
        id,
        related: [
          { table: 'variant_barcodes', column: 'variant_id', values: [v1, 'not-a-uuid'] },
          { table: 'variant_components', column: 'variant_id', values: [] },
        ],
        page: 2,
        pageSize: 25,
      })
    ).toEqual({
      p_table: 'products',
      p_id: id,
      p_related: [{ table: 'variant_barcodes', column: 'variant_id', values: [v1] }],
      p_offset: 50,
      p_limit: 25,
    });
  });

  it('refuses anything that is not a table name and uuid', async () => {
    const { historyArgs } = await import('./audit');
    expect(() => historyArgs({ table: 'x,y', id })).toThrow();
    expect(() => historyArgs({ table: 'products', id: 'nope' })).toThrow();
  });
});
