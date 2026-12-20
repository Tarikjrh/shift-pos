import { applyListParams } from './list';
import { activeOnly, softDelete } from './records';
import { unwrap, supabase, unwrapList } from './client';

// ----------------------------------------------------------------------
// Categories (a tree; loaded whole: a business has tens, not thousands)
// ----------------------------------------------------------------------

export const categoryKeys = {
  all: ['categories'],
  tree: ['categories', 'tree'],
};

/** Categories in tree order: { id, parent_id, name, depth, path, path_ids, product_count, … }. */
export async function fetchCategoryTree() {
  return unwrap(
    await supabase
      .from('category_tree')
      .select('id, parent_id, name, color, sort, is_active, depth, path, path_ids, product_count')
      .order('sort_key')
  );
}

/** A category and all its subcategories (for "in this category" filters). */
export function categoryWithDescendants(tree, id) {
  if (!id) return [];
  return (tree ?? []).filter((c) => c.path_ids.includes(id)).map((c) => c.id);
}

const categoryRow = (values) => ({
  name: values.name,
  parent_id: values.parent_id || null,
  color: values.color || null,
  sort: Number(values.sort) || 0,
  is_active: values.is_active ?? true,
});

export async function createCategory(values) {
  return unwrap(
    await supabase.from('categories').insert(categoryRow(values)).select('id').single()
  );
}

export async function updateCategory({ id, ...values }) {
  return unwrap(
    await supabase.from('categories').update(categoryRow(values)).eq('id', id).select('id').single()
  );
}

export const deleteCategory = (id) => softDelete('categories', id);

// ----------------------------------------------------------------------
// Brands
// ----------------------------------------------------------------------

export const brandKeys = {
  all: ['brands'],
  list: (params) => ['brands', 'list', params],
  options: ['brands', 'options'],
  search: (q) => ['brands', 'search', q],
};

const BRAND_FIELDS = 'id, name, is_active, created_at, updated_at';

/** Server-side brand list. params.filters: { status?: 'active'|'inactive' } */
export async function fetchBrands(params) {
  let query = activeOnly(supabase.from('brands').select(BRAND_FIELDS, { count: 'exact' }));
  if (params.filters?.status) query = query.eq('is_active', params.filters.status === 'active');

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['name'],
      sortable: ['name', 'created_at'],
      defaultSort: { field: 'name', direction: 'asc' },
    })
  );
}

/** Brands for pickers and filters, by name (capped: pickers also search). */
export async function fetchBrandOptions(q = '') {
  let query = activeOnly(supabase.from('brands').select('id, name')).order('name').limit(500);
  if (q.trim()) query = query.ilike('name', `%${q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
  return unwrap(await query);
}

export async function createBrand({ name, is_active = true }) {
  return unwrap(
    await supabase.from('brands').insert({ name, is_active }).select(BRAND_FIELDS).single()
  );
}

export async function updateBrand({ id, name, is_active }) {
  return unwrap(
    await supabase
      .from('brands')
      .update({ name, is_active })
      .eq('id', id)
      .select(BRAND_FIELDS)
      .single()
  );
}

export const deleteBrand = (id) => softDelete('brands', id);

// ----------------------------------------------------------------------
// Tax classes (used only when the business turns tax on)
// ----------------------------------------------------------------------

export const taxClassKeys = {
  all: ['tax-classes'],
  list: ['tax-classes', 'list'],
};

export async function fetchTaxClasses() {
  return unwrap(
    await activeOnly(
      supabase.from('tax_classes').select('id, name, rate, is_default, is_active, sort')
    )
      .order('sort')
      .order('name')
  );
}

const taxRow = (values) => ({
  name: values.name,
  rate: Number(values.rate),
  is_active: values.is_active ?? true,
  sort: Number(values.sort) || 0,
});

export async function createTaxClass(values) {
  return unwrap(await supabase.from('tax_classes').insert(taxRow(values)).select('id').single());
}

export async function updateTaxClass({ id, ...values }) {
  return unwrap(
    await supabase.from('tax_classes').update(taxRow(values)).eq('id', id).select('id').single()
  );
}

/** Makes one tax class the default (unsets the old one first: only one default allowed). */
export async function setDefaultTaxClass(id) {
  unwrap(
    await supabase
      .from('tax_classes')
      .update({ is_default: false })
      .eq('is_default', true)
      .neq('id', id)
  );
  return unwrap(
    await supabase
      .from('tax_classes')
      .update({ is_default: true })
      .eq('id', id)
      .select('id')
      .single()
  );
}

export const deleteTaxClass = (id) => softDelete('tax_classes', id);
