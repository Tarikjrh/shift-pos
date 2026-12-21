// ----------------------------------------------------------------------
// Products <-> CSV. One row per variant; rows of one product share its name
// (or product_id). Blank cells leave existing values unchanged.
// ----------------------------------------------------------------------
// i18n-namespace: catalog
import { fixedT } from 'src/locales/t-key';

const t = fixedT('catalog');

export const CSV_COLUMNS = [
  'product_id',
  'variant_id',
  'type',
  'name',
  'description',
  'category',
  'brand',
  'tax_class',
  'track_stock',
  'product_active',
  'option1_name',
  'option1_value',
  'option2_name',
  'option2_value',
  'option3_name',
  'option3_value',
  'sku',
  'barcodes',
  'price',
  'cost',
  'variant_active',
];

const yesNo = (value) => (value === null || value === undefined ? '' : value ? 'yes' : 'no');

/** export_products() rows -> CSV objects (cost column only for people who may see costs). */
export function exportColumns({ canCost }) {
  return CSV_COLUMNS.filter((c) => canCost || c !== 'cost');
}

export function exportRowsToCsvObjects(rows) {
  return rows.map((r) => ({
    ...r,
    track_stock: yesNo(r.track_stock),
    product_active: yesNo(r.product_active),
    variant_active: yesNo(r.variant_active),
    price: r.price === null ? '' : Number(r.price),
    cost: r.cost === null || r.cost === undefined ? '' : Number(r.cost),
  }));
}

// ----------------------------------------------------------------------

const BOOLEANS = {
  yes: true,
  y: true,
  true: true,
  1: true,
  no: false,
  n: false,
  false: false,
  0: false,
};

function parseBool(value) {
  const key = value.trim().toLowerCase();
  return key in BOOLEANS ? BOOLEANS[key] : undefined;
}

/** "$1,234.50" -> 1234.5; "" -> undefined; junk -> NaN */
function parseMoney(value) {
  const text = value
    .trim()
    .replace(/^[$]|\s*(usd|\$)$/gi, '')
    .replace(/,/g, '');
  if (!text) return undefined;
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Parsed CSV objects -> one import payload per product (see import_products()).
 * Returns { products: [{ payload, rows: [line numbers] }], errors: [{ line, message }] }.
 * Line numbers count the header as line 1.
 */
export function csvToImportPayloads({ columns, rows }, { canCost = false } = {}) {
  const errors = [];
  const has = new Set(columns);

  if (!has.has('name') && !has.has('sku') && !has.has('product_id')) {
    return {
      products: [],
      errors: [
        {
          line: 1,
          message: t('The file needs a "name" column (or "sku" to update existing items).'),
        },
      ],
    };
  }
  if (has.has('cost') && !canCost) {
    // a warning: the rest of the file can still be imported
    errors.push({
      line: 1,
      warning: true,
      message: t('The cost column is ignored: you can’t set cost prices.'),
    });
  }

  const groups = new Map();
  rows.forEach((row, i) => {
    const line = i + 2;
    const id = UUID.test(row.product_id ?? '') ? row.product_id.toLowerCase() : '';
    const name = (row.name ?? '').trim();
    const key = id
      ? `id:${id}`
      : name
        ? `name:${name.toLowerCase()}`
        : row.sku
          ? `sku:${row.sku.toLowerCase()}`
          : '';
    if (!key) {
      errors.push({ line, message: t('Each row needs a name (or a SKU of an existing item).') });
      return;
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ row, line });
  });

  const products = [];
  groups.forEach((items) => {
    const first = (column) =>
      items.map(({ row }) => (row[column] ?? '').trim()).find(Boolean) ?? '';
    const payload = {};
    const rowErrors = [];
    const fail = (line, message) => rowErrors.push({ line, message });

    const id = first('product_id');
    if (UUID.test(id)) payload.id = id;
    if (first('name')) payload.name = first('name');
    if (first('description')) payload.description = first('description');
    if (has.has('category') && first('category')) payload.category_path = first('category');
    if (has.has('brand') && first('brand')) payload.brand_name = first('brand');
    if (has.has('tax_class') && first('tax_class')) payload.tax_class_name = first('tax_class');

    const type = first('type').toLowerCase();
    if (type) {
      if (type === 'product' || type === 'service') payload.type = type;
      else
        fail(
          items[0].line,
          t('Type must be "product" or "service", not "{{type}}".', { type: first('type') })
        );
    }
    [
      ['track_stock', 'track_stock'],
      ['product_active', 'is_active'],
    ].forEach(([column, key]) => {
      const value = first(column);
      if (!value) return;
      const parsed = parseBool(value);
      if (parsed === undefined) fail(items[0].line, t('{{column}} must be yes or no.', { column }));
      else payload[key] = parsed;
    });

    // options, in the order they appear
    const options = [];
    [1, 2, 3].forEach((n) => {
      const optionName = first(`option${n}_name`);
      if (!optionName) return;
      const values = [];
      items.forEach(({ row }) => {
        const v = (row[`option${n}_value`] ?? '').trim();
        if (v && !values.some((x) => x.toLowerCase() === v.toLowerCase())) values.push(v);
      });
      options.push({ n, name: optionName, values });
    });
    if (options.length) payload.options = options.map(({ name, values }) => ({ name, values }));

    payload.variants = items.map(({ row, line }) => {
      const variant = { options: {} };
      options.forEach(({ n, name }) => {
        const v = (row[`option${n}_value`] ?? '').trim();
        if (v) variant.options[name] = v;
        else fail(line, t('Missing a value for {{option}}.', { option: name }));
      });
      if (UUID.test(row.variant_id ?? '')) variant.id = row.variant_id.toLowerCase();
      if (row.sku) {
        if (/\s/.test(row.sku)) fail(line, t('SKU "{{sku}}" has a space.', { sku: row.sku }));
        variant.sku = row.sku;
      }
      const price = parseMoney(row.price ?? '');
      if (Number.isNaN(price))
        fail(line, t('Price "{{value}}" is not a number.', { value: row.price }));
      else if (price !== undefined) variant.price = price;
      if (canCost) {
        const cost = parseMoney(row.cost ?? '');
        if (Number.isNaN(cost))
          fail(line, t('Cost "{{value}}" is not a number.', { value: row.cost }));
        else if (cost !== undefined) variant.cost = cost;
      }
      if (row.variant_active) {
        const active = parseBool(row.variant_active);
        if (active === undefined)
          fail(line, t('{{column}} must be yes or no.', { column: 'variant_active' }));
        else variant.is_active = active;
      }
      if (row.barcodes) {
        variant.barcodes = row.barcodes
          .split(/[|;]/)
          .map((b) => b.trim())
          .filter(Boolean);
        if (variant.barcodes.some((b) => /\s/.test(b)))
          fail(line, t('Barcodes can’t contain spaces.'));
      }
      return variant;
    });

    if (!options.length && items.length > 1) {
      fail(
        items[1].line,
        payload.name
          ? t(
              '"{{name}}" is listed {{count}} times without options. Add option columns (e.g. option1_name = Size) or give each a different name.',
              { name: payload.name, count: items.length }
            )
          : t(
              'This product is listed {{count}} times without options. Add option columns (e.g. option1_name = Size) or give each a different name.',
              { count: items.length }
            )
      );
    }

    errors.push(...rowErrors);
    products.push({ payload, lines: items.map((x) => x.line) });
  });

  return { products, errors };
}
