import { it, expect, describe } from 'vitest';

import { toCsv, parseCsv, csvToObjects } from './csv';

describe('parseCsv', () => {
  it('reads quoted fields, escaped quotes, commas and newlines', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"\nthere'],
    ]);
  });

  it('skips the BOM and blank lines', () => {
    expect(parseCsv('\uFEFFname\n\n,\nShampoo')).toEqual([['name'], ['Shampoo']]);
  });

  it('keeps empty trailing cells', () => {
    expect(parseCsv('a,b,\n1,,')).toEqual([
      ['a', 'b', ''],
      ['1', '', ''],
    ]);
  });
});

describe('csvToObjects', () => {
  it('keys rows by trimmed, lower-cased headers', () => {
    expect(
      csvToObjects([
        [' Name ', 'SKU'],
        ['Tee', ' T1 '],
      ])
    ).toEqual({
      columns: ['name', 'sku'],
      rows: [{ name: 'Tee', sku: 'T1' }],
    });
  });
});

describe('toCsv', () => {
  it('quotes when needed and round-trips', () => {
    const text = toCsv(
      ['name', 'price'],
      [
        { name: 'Tee, "big"', price: 12.5 },
        { name: 'شامبو', price: null },
      ]
    );
    expect(text).toBe('\uFEFFname,price\r\n"Tee, ""big""",12.5\r\nشامبو,\r\n');
    expect(parseCsv(text)).toEqual([
      ['name', 'price'],
      ['Tee, "big"', '12.5'],
      ['شامبو', ''],
    ]);
  });

  it('defuses spreadsheet formulas in text', () => {
    expect(toCsv(['a'], [{ a: '=HYPERLINK("x")' }])).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
