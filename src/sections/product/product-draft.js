// ----------------------------------------------------------------------
// The product editor works on a "draft": plain data with client-side keys,
// turned into the save_product payload on save. Pure functions, unit-tested.
// ----------------------------------------------------------------------
// i18n-namespace: catalog
import { fixedT } from 'src/locales/t-key';

const t = fixedT('catalog');

let seq = 0;
/** A client-side key for new options, values and variants. */
export const newKey = (prefix = 'k') => `${prefix}-${Date.now().toString(36)}-${(seq += 1)}`;

/** Stable key of a variant's combination: option keys and value keys, in option order. */
export function comboKey(options, values) {
  return options.map((o) => `${o.key}=${values?.[o.key] ?? ''}`).join('|');
}

/** Every combination of the options' values: [{ [optionKey]: valueKey }]. */
export function combinations(options) {
  const usable = options.filter((o) => o.values.length);
  if (!usable.length) return [{}];
  return usable.reduce(
    (combos, option) =>
      combos.flatMap((combo) => option.values.map((v) => ({ ...combo, [option.key]: v.key }))),
    [{}]
  );
}

const blankVariant = (defaults = {}) => ({
  key: newKey('v'),
  id: null,
  values: {},
  sku: '',
  price: defaults.price ?? '',
  cost: defaults.cost ?? '',
  is_active: true,
  barcodes: [],
  location_prices: [],
  components: [],
});

/**
 * Variants for the current options: one per combination (minus the ones the user removed).
 * Existing variants are kept by combination; when an option is added or removed, an existing
 * variant moves to the first combination it agrees with, so it keeps its id (and stock history).
 * New combinations copy the price and cost of the first existing variant.
 */
export function syncVariants({ options, variants, removed = [] }) {
  const removedSet = new Set(removed);
  const optionKeys = new Set(options.map((o) => o.key));
  const valueKeys = new Set(options.flatMap((o) => o.values.map((v) => v.key)));
  const defaults = variants[0] ?? {};
  const claimed = new Set();

  // values that no longer exist don't count when matching
  const liveValues = (variant) =>
    Object.fromEntries(
      Object.entries(variant.values ?? {}).filter(([o, v]) => optionKeys.has(o) && valueKeys.has(v))
    );

  const agrees = (variant, combo) =>
    Object.entries(liveValues(variant)).every(([o, v]) => combo[o] === v) &&
    // a variant whose value was deleted doesn't move elsewhere
    Object.keys(variant.values ?? {}).every(
      (o) => !optionKeys.has(o) || valueKeys.has(variant.values[o])
    );

  const exact = (variant, combo) =>
    comboKey(options, liveValues(variant)) === comboKey(options, combo);

  return combinations(options)
    .filter((combo) => !removedSet.has(comboKey(options, combo)))
    .map((combo) => {
      const match =
        variants.find((v) => !claimed.has(v.key) && exact(v, combo)) ??
        variants.find((v) => !claimed.has(v.key) && agrees(v, combo));
      if (match) {
        claimed.add(match.key);
        return { ...match, values: combo };
      }
      return { ...blankVariant({ price: defaults.price, cost: defaults.cost }), values: combo };
    });
}

/** "Red / M" for a draft variant. */
export function variantTitle(options, variant) {
  return options
    .map((o) => o.values.find((v) => v.key === variant.values?.[o.key])?.value)
    .filter(Boolean)
    .join(' / ');
}

// ----------------------------------------------------------------------

const num = (value) => (value === null || value === undefined ? '' : String(Number(value)));

/** A fetched product (+ costs) -> draft. `product` null -> a new draft of `type`. */
export function toDraft(product, { costs = {}, type = 'product' } = {}) {
  if (!product) {
    return {
      id: null,
      type,
      name: '',
      description: '',
      category_id: '',
      brand_id: '',
      tax_class_id: '',
      track_stock: type === 'product',
      is_active: true,
      options: [],
      variants: [blankVariant()],
      removed: [],
      images: [],
    };
  }

  const options = product.options.map((o) => ({
    key: o.id,
    id: o.id,
    name: o.name,
    values: o.values.map((v) => ({ key: v.id, id: v.id, value: v.value })),
  }));
  const optionOfValue = Object.fromEntries(
    options.flatMap((o) => o.values.map((v) => [v.key, o.key]))
  );

  return {
    id: product.id,
    type: product.type,
    name: product.name,
    description: product.description ?? '',
    category_id: product.category_id ?? '',
    brand_id: product.brand_id ?? '',
    tax_class_id: product.tax_class_id ?? '',
    track_stock: product.track_stock,
    is_active: product.is_active,
    options,
    variants: product.variants.map((v) => ({
      key: v.id,
      id: v.id,
      values: Object.fromEntries(
        v.option_value_ids.filter((id) => optionOfValue[id]).map((id) => [optionOfValue[id], id])
      ),
      sku: v.sku ?? '',
      price: num(v.price),
      cost: costs[v.id] === undefined ? '' : num(costs[v.id]),
      is_active: v.is_active,
      barcodes: v.barcodes ?? [],
      location_prices: (v.location_prices ?? []).map((lp) => ({
        location_id: lp.location_id,
        price: num(lp.price),
      })),
      components: (v.components ?? []).map((c) => ({
        variant_id: c.component_variant_id,
        quantity: num(c.quantity),
        label: c.component
          ? [c.component.product?.name, c.component.title].filter(Boolean).join(' · ')
          : '',
      })),
    })),
    removed: [],
    images: product.images.map((i) => ({ path: i.path })),
  };
}

const isMoney = (value) => value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;

/** Problems that stop a save: [{ field, message }]. Empty = OK. */
export function validateDraft(draft) {
  const errors = [];
  const add = (field, message) => errors.push({ field, message });

  if (!draft.name.trim()) add('name', t('Give it a name'));

  const names = draft.options.map((o) => o.name.trim().toLowerCase());
  draft.options.forEach((o, i) => {
    if (!o.name.trim()) add(`options.${i}`, t('Every option needs a name (e.g. Size)'));
    else if (names.indexOf(o.name.trim().toLowerCase()) !== i)
      add(`options.${i}`, t('“{{name}}” is listed twice', { name: o.name }));
    if (!o.values.length)
      add(
        `options.${i}`,
        o.name
          ? t('Add at least one value to {{option}}', { option: o.name })
          : t('Add at least one value to the option')
      );
  });
  if (draft.options.length > 3) add('options', t('Up to 3 options'));
  if (!draft.variants.length) add('variants', t('Keep at least one variant'));

  const skus = new Map();
  draft.variants.forEach((v, i) => {
    if (!isMoney(v.price)) add(`variants.${i}.price`, t('Enter a price (0 or more)'));
    if (v.cost !== '' && !isMoney(v.cost)) add(`variants.${i}.cost`, t('Cost must be 0 or more'));
    const sku = v.sku.trim().toLowerCase();
    if (sku) {
      if (/\s/.test(sku)) add(`variants.${i}.sku`, t('No spaces in a SKU'));
      if (skus.has(sku))
        add(`variants.${i}.sku`, t('SKU {{sku}} is used twice', { sku: v.sku.trim() }));
      skus.set(sku, i);
    }
    v.location_prices.forEach((lp) => {
      if (lp.price !== '' && !isMoney(lp.price))
        add(`variants.${i}.location_prices`, t('Location prices must be 0 or more'));
    });
    v.components.forEach((c) => {
      if (!(Number(c.quantity) > 0))
        add(`variants.${i}.components`, t('Component quantities must be more than 0'));
    });
  });

  return errors;
}

/** Draft -> save_product payload. Costs are sent only by people who may see them. */
export function toPayload(draft, { canCost = false } = {}) {
  const valueText = Object.fromEntries(
    draft.options.flatMap((o) => o.values.map((v) => [v.key, v.value.trim()]))
  );

  return {
    id: draft.id,
    type: draft.type,
    name: draft.name.trim(),
    description: draft.description.trim(),
    category_id: draft.category_id || null,
    brand_id: draft.brand_id || null,
    tax_class_id: draft.tax_class_id || null,
    track_stock: draft.type === 'product' && draft.track_stock,
    is_active: draft.is_active,
    options: draft.options.map((o) => ({
      ...(o.id ? { id: o.id } : {}),
      name: o.name.trim(),
      values: o.values.map((v) => ({ ...(v.id ? { id: v.id } : {}), value: v.value.trim() })),
    })),
    variants: draft.variants.map((v) => ({
      ...(v.id ? { id: v.id } : {}),
      options: Object.fromEntries(
        draft.options.map((o) => [o.name.trim(), valueText[v.values[o.key]]]).filter(([, x]) => x)
      ),
      sku: v.sku.trim() || null,
      price: Number(v.price),
      ...(canCost ? { cost: v.cost === '' ? 0 : Number(v.cost) } : {}),
      is_active: v.is_active,
      barcodes: [...new Set(v.barcodes.map((b) => b.trim()).filter(Boolean))],
      location_prices: v.location_prices
        .filter((lp) => lp.location_id && lp.price !== '')
        .map((lp) => ({ location_id: lp.location_id, price: Number(lp.price) })),
      components:
        draft.type === 'service' || v.components.length
          ? v.components.map((c) => ({ variant_id: c.variant_id, quantity: Number(c.quantity) }))
          : [],
    })),
    images: draft.images.map((i) => ({ path: i.path })),
  };
}
