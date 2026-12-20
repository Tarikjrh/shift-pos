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
