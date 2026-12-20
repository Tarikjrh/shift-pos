import { it, expect, describe } from 'vitest';

import {
  toDraft,
  toPayload,
  syncVariants,
  combinations,
  variantTitle,
  validateDraft,
} from './product-draft';

const size = {
  key: 'size',
  name: 'Size',
  values: [
    { key: 's', value: 'S' },
    { key: 'm', value: 'M' },
  ],
};
const color = {
  key: 'color',
  name: 'Color',
  values: [
    { key: 'red', value: 'Red' },
    { key: 'blue', value: 'Blue' },
  ],
};

const variant = (key, values, extra = {}) => ({
  key,
  id: key,
  values,
  sku: '',
  price: '10',
  cost: '',
  is_active: true,
  barcodes: [],
  location_prices: [],
  components: [],
  ...extra,
});

describe('combinations', () => {
  it('is one empty combination without options', () => {
    expect(combinations([])).toEqual([{}]);
  });
  it('crosses every value', () => {
    expect(combinations([size, color])).toHaveLength(4);
  });
});

describe('syncVariants', () => {
  it('keeps the default variant (and its id) when the first option is added', () => {
    const result = syncVariants({ options: [size], variants: [variant('v1', {}, { sku: 'A' })] });
    expect(result.map((v) => [v.id, v.values, v.sku, v.price])).toEqual([
      ['v1', { size: 's' }, 'A', '10'],
      [null, { size: 'm' }, '', '10'],
    ]);
  });

  it('keeps variants by combination when a value is added', () => {
    const before = [variant('v1', { size: 's' }), variant('v2', { size: 'm' })];
    const more = { ...size, values: [...size.values, { key: 'l', value: 'L' }] };
    expect(syncVariants({ options: [more], variants: before }).map((v) => v.id)).toEqual([
      'v1',
      'v2',
      null,
    ]);
  });

  it('drops the variants of a removed value', () => {
    const before = [variant('v1', { size: 's' }), variant('v2', { size: 'm' })];
    const onlyM = { ...size, values: [size.values[1]] };
    expect(syncVariants({ options: [onlyM], variants: before }).map((v) => v.id)).toEqual(['v2']);
  });

  it('extends existing variants with a new option and keeps their ids', () => {
    const before = [variant('v1', { size: 's' }), variant('v2', { size: 'm' })];
    const result = syncVariants({ options: [size, color], variants: before });
    expect(result.map((v) => v.id)).toEqual(['v1', null, 'v2', null]);
    expect(result[0].values).toEqual({ size: 's', color: 'red' });
  });

  it('merges variants when an option is removed (first one wins)', () => {
    const before = [
      variant('v1', { size: 's', color: 'red' }),
      variant('v2', { size: 's', color: 'blue' }),
      variant('v3', { size: 'm', color: 'red' }),
    ];
    expect(syncVariants({ options: [size], variants: before }).map((v) => v.id)).toEqual([
      'v1',
      'v3',
    ]);
  });

  it('leaves out combinations the user removed', () => {
    const before = [variant('v1', { size: 's' })];
    expect(syncVariants({ options: [size], variants: before, removed: ['size=m'] })).toHaveLength(
      1
    );
  });
});

describe('payload', () => {
  const draft = {
    ...toDraft(null),
    name: ' Tee ',
    options: [size],
    variants: [
      variant('v1', { size: 's' }, { sku: ' T-S ', cost: '4', barcodes: ['1', ' 1 ', ''] }),
      { ...variant('new', { size: 'm' }), id: null },
    ],
  };

  it('names options and values, trims, and leaves out costs without permission', () => {
    const payload = toPayload(draft);
    expect(payload.name).toBe('Tee');
    expect(payload.options).toEqual([{ name: 'Size', values: [{ value: 'S' }, { value: 'M' }] }]);
    expect(payload.variants[0]).toMatchObject({
      id: 'v1',
      options: { Size: 'S' },
      sku: 'T-S',
      price: 10,
      barcodes: ['1'],
    });
    expect(payload.variants[0]).not.toHaveProperty('cost');
    expect(payload.variants[1]).not.toHaveProperty('id');
  });

  it('sends costs with permission', () => {
    expect(toPayload(draft, { canCost: true }).variants.map((v) => v.cost)).toEqual([4, 0]);
  });

  it('titles variants in option order', () => {
    expect(variantTitle([size, color], { values: { color: 'red', size: 'm' } })).toBe('M / Red');
  });
});

describe('validateDraft', () => {
  it('needs a name and valid prices, and unique SKUs', () => {
    const draft = {
      ...toDraft(null),
      variants: [variant('a', {}, { price: '', sku: 'X' }), variant('b', {}, { sku: 'x' })],
    };
    expect(validateDraft(draft).map((e) => e.message)).toEqual([
      'Give it a name',
      'Enter a price (0 or more)',
      'SKU x is used twice',
    ]);
  });

  it('needs named options with values', () => {
    const draft = {
      ...toDraft(null),
      name: 'A',
      options: [{ key: 'o', name: '', values: [] }],
      variants: [variant('a', {})],
    };
    expect(validateDraft(draft).map((e) => e.message)).toEqual([
      'Every option needs a name (e.g. Size)',
      'Add at least one value to the option',
    ]);
  });
});

describe('toDraft', () => {
  it('maps a fetched product, its option values and costs', () => {
    const draft = toDraft(
      {
        id: 'p',
        type: 'product',
        name: 'Tee',
        description: null,
        category_id: null,
        brand_id: null,
        tax_class_id: null,
        track_stock: true,
        is_active: true,
        options: [{ id: 'o1', name: 'Size', values: [{ id: 'val1', value: 'S' }] }],
        variants: [
          {
            id: 'v1',
            option_value_ids: ['val1'],
            sku: null,
            price: '12.5000',
            is_active: true,
            barcodes: ['111'],
            location_prices: [],
            components: [],
          },
        ],
        images: [],
      },
      { costs: { v1: 6 } }
    );
    expect(draft.variants[0]).toMatchObject({
      values: { o1: 'val1' },
      price: '12.5',
      cost: '6',
      sku: '',
    });
  });
});
