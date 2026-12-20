import { it, expect, describe } from 'vitest';

import { csvToObjects } from 'src/utils/csv';

import { csvToImportPayloads, exportRowsToCsvObjects } from './product-csv';

const parse = (rows, options) => csvToImportPayloads(csvToObjects(rows), options);

describe('csvToImportPayloads', () => {
  it('groups variant rows into one product with its options', () => {
    const { products, errors } = parse(
      [
        ['name', 'category', 'option1_name', 'option1_value', 'sku', 'price', 'barcodes', 'cost'],
        ['Tee', 'Clothes > Tops', 'Size', 'S', 'T-S', '$10.50', '111|222', '4'],
        ['tee', '', '', 'M', 'T-M', '1,011', '', ''],
      ],
      { canCost: true }
    );
    expect(errors).toEqual([]);
    expect(products).toHaveLength(1);
    expect(products[0].lines).toEqual([2, 3]);
    expect(products[0].payload).toEqual({
      name: 'Tee',
      category_path: 'Clothes > Tops',
      options: [{ name: 'Size', values: ['S', 'M'] }],
      variants: [
        { options: { Size: 'S' }, sku: 'T-S', price: 10.5, cost: 4, barcodes: ['111', '222'] },
        { options: { Size: 'M' }, sku: 'T-M', price: 1011 },
      ],
    });
  });

  it('a product without options is one row with an empty option set', () => {
    const { products } = parse([
      ['name', 'type', 'price', 'product_active', 'track_stock'],
      ['Haircut', 'Service', '20', 'yes', 'no'],
    ]);
    expect(products[0].payload).toEqual({
      name: 'Haircut',
      type: 'service',
      is_active: true,
      track_stock: false,
      variants: [{ options: {}, price: 20 }],
    });
  });

  it('ignores costs for people who may not set them, and says so', () => {
    const { products, errors } = parse([
      ['name', 'price', 'cost'],
      ['A', '1', '2'],
    ]);
    expect(products[0].payload.variants[0]).not.toHaveProperty('cost');
    expect(errors[0].message).toMatch(/cost column is ignored/);
  });

  it('reports bad cells with their line numbers', () => {
    const { errors } = parse([
      ['name', 'type', 'price', 'option1_name', 'option1_value', 'variant_active'],
      ['A', 'thing', 'abc', 'Size', '', 'maybe'],
    ]);
    expect(errors.map((e) => [e.line, e.message])).toEqual([
      [2, 'Type must be "product" or "service", not "thing".'],
      [2, 'Missing a value for Size.'],
      [2, 'Price "abc" is not a number.'],
      [2, 'variant_active must be yes or no.'],
    ]);
  });

  it('flags the same name twice without options', () => {
    const { errors } = parse([
      ['name', 'price'],
      ['A', '1'],
      ['a', '2'],
    ]);
    expect(errors[0].line).toBe(3);
  });

  it('needs a name column', () => {
    expect(parse([['price'], ['1']]).errors[0].message).toMatch(/name/);
  });

  it('groups by product_id when given', () => {
    const id = '11111111-1111-1111-1111-111111111111';
    const { products } = parse([
      ['product_id', 'name', 'price'],
      [id, 'Old name', '1'],
    ]);
    expect(products[0].payload.id).toBe(id);
  });
});

describe('exportRowsToCsvObjects', () => {
  it('writes booleans as yes/no and numbers plainly', () => {
    expect(
      exportRowsToCsvObjects([
        {
          track_stock: true,
          product_active: false,
          variant_active: true,
          price: '12.5000',
          cost: null,
        },
      ])
    ).toEqual([
      { track_stock: 'yes', product_active: 'no', variant_active: 'yes', price: 12.5, cost: '' },
    ]);
  });
});
