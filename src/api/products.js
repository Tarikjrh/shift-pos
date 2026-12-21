// i18n-namespace: catalog
import { tKey } from 'src/locales/t-key';

import { applyListParams } from './list';
import { rpc, unwrap, supabase, unwrapList } from './client';
import { activeOnly, softDelete, restoreRecord } from './records';

// ----------------------------------------------------------------------

export const productKeys = {
  all: ['products'],
  list: (params) => ['products', 'list', params],
  detail: (id) => ['products', 'detail', id],
  costs: (id) => ['products', 'costs', id],
  historyIds: (id) => ['products', 'history-ids', id],
  variantSearch: (q) => ['products', 'variant-search', q],
};

/** Labels: translate where shown, with t(PRODUCT_TYPES[type]) in the catalog namespace. */
export const PRODUCT_TYPES = {
  product: tKey('Product'),
  service: tKey('Service'),
};

/**
 * Server-side product list (one row per product, from the product_list view).
 * params.filters: { type?, category? (ids incl. subcategories, comma-separated by the caller), brand?, status? }
 *   status: 'active' | 'inactive' | 'deleted' (default: everything not deleted)
 */
export async function fetchProducts(params) {
  const { filters = {} } = params;

  let query = supabase
    .from('product_list')
    .select(
      'id, type, name, category_id, category_name, brand_id, brand_name, track_stock, is_active, created_at, updated_at, deleted_at, variant_count, price_min, price_max, sku, image_path',
      { count: 'exact' }
    );

  query = filters.status === 'deleted' ? query.not('deleted_at', 'is', null) : activeOnly(query);
  if (filters.status === 'active') query = query.eq('is_active', true);
  if (filters.status === 'inactive') query = query.eq('is_active', false);
  if (filters.type) query = query.eq('type', filters.type);
  if (filters.brand) query = query.eq('brand_id', filters.brand);
  if (filters.categoryIds?.length) query = query.in('category_id', filters.categoryIds);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['name', 'price_min', 'created_at', 'updated_at', 'category_name', 'brand_name'],
      defaultSort: { field: 'name', direction: 'asc' },
    })
  );
}

// ----------------------------------------------------------------------

const PRODUCT_DETAIL = `
  id, type, name, description, category_id, brand_id, tax_class_id, track_stock, is_active,
  created_at, updated_at, deleted_at,
  options:product_options(id, name, sort, deleted_at,
    values:product_option_values(id, value, sort, deleted_at)),
  variants:product_variants!product_id(id, option_value_ids, title, sku, price, is_active, sort, deleted_at,
    barcodes:variant_barcodes(id, barcode, created_at, deleted_at),
    location_prices:variant_location_prices(id, location_id, price, deleted_at),
    components:variant_components!variant_id(id, component_variant_id, quantity, deleted_at,
      component:product_variants!component_variant_id(id, title, sku, product:products!product_id(id, name)))),
  images:product_images(id, path, variant_id, sort, deleted_at)
`;

const alive = (rows) => (rows ?? []).filter((r) => !r.deleted_at);
const bySort = (a, b) => (a.sort ?? 0) - (b.sort ?? 0);

/** A product with its live options, variants (no cost), barcodes, prices, components and images. */
export async function fetchProduct(id) {
  const p = unwrap(await supabase.from('products').select(PRODUCT_DETAIL).eq('id', id).single());

  return {
    ...p,
    options: alive(p.options)
      .sort(bySort)
      .map((o) => ({ ...o, values: alive(o.values).sort(bySort) })),
    variants: alive(p.variants)
      .sort(bySort)
      .map((v) => ({
        ...v,
        barcodes: alive(v.barcodes)
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .map((b) => b.barcode),
        location_prices: alive(v.location_prices),
        components: alive(v.components),
      })),
    images: alive(p.images).sort(bySort),
  };
}

/** { [variantId]: cost } — empty without products.view_cost. */
export async function fetchVariantCosts(productId) {
  const rows = await rpc('variant_costs', { p_product_id: productId });
  return Object.fromEntries((rows ?? []).map((r) => [r.variant_id, Number(r.cost)]));
}

/** Saves a whole product (see supabase/migrations/*_save_product.sql). Returns its id. */
export async function saveProduct(payload) {
  return rpc('save_product', { p_product: payload });
}

export const deleteProduct = (id) => softDelete('products', id);
export const restoreProduct = (id) => restoreRecord('products', id);

/** Ids of every variant and option a product ever had (for its History tab). */
export async function fetchProductHistoryIds(productId) {
  const [variants, options] = await Promise.all([
    supabase.from('product_variants').select('id').eq('product_id', productId),
    supabase.from('product_options').select('id').eq('product_id', productId),
  ]);
  return {
    variantIds: unwrap(variants).map((v) => v.id),
    optionIds: unwrap(options).map((o) => o.id),
  };
}

// ----------------------------------------------------------------------
// Images (public bucket; a new picture is a new file)
// ----------------------------------------------------------------------

export function productImageUrl(path) {
  if (!path) return null;
  return supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl;
}

export async function uploadProductImage(file) {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
  const path = `products/${crypto.randomUUID()}.${ext || 'jpg'}`;

  unwrap(
    await supabase.storage
      .from('product-images')
      .upload(path, file, { cacheControl: '31536000', upsert: false, contentType: file.type })
  );

  return path;
}

// ----------------------------------------------------------------------
// Picking variants (service components)
// ----------------------------------------------------------------------

/** Stocked product variants matching a search, for pickers: [{ id, label, sku }]. */
export async function searchStockVariants(q, { excludeProductId } = {}) {
  let products = supabase
    .from('product_list')
    .select('id, name')
    .is('deleted_at', null)
    .eq('type', 'product')
    .eq('track_stock', true)
    .order('name')
    .limit(20);
  if (q.trim()) {
    products = products.ilike('search', `%${q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
  }
  if (excludeProductId) products = products.neq('id', excludeProductId);

  const found = unwrap(await products);
  if (!found.length) return [];

  const variants = unwrap(
    await activeOnly(
      supabase.from('product_variants').select('id, product_id, title, sku, sort')
    ).in(
      'product_id',
      found.map((p) => p.id)
    )
  );

  const nameOf = Object.fromEntries(found.map((p) => [p.id, p.name]));
  return variants
    .map((v) => ({
      id: v.id,
      sku: v.sku,
      label: v.title ? `${nameOf[v.product_id]} · ${v.title}` : nameOf[v.product_id],
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

// ----------------------------------------------------------------------
// CSV import / export
// ----------------------------------------------------------------------

/** Variant rows of the products matching the list filters (built on the server). */
export async function exportProducts({ q, filters = {}, categoryIds }) {
  return rpc('export_products', {
    p_q: q || null,
    p_type: filters.type || null,
    p_category_ids: categoryIds?.length ? categoryIds : null,
    p_brand_id: filters.brand || null,
    p_status: filters.status || null,
  });
}

/**
 * Imports product payloads (all or nothing per call). dryRun: check only.
 * Returns { saved, created, updated, errors, results: [{ index, ok, action?, error? }] }.
 */
export async function importProducts(payloads, { dryRun }) {
  return rpc('import_products', { p_products: payloads, p_dry_run: dryRun });
}
