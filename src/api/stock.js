// i18n-namespace: inventory
import { tKey } from 'src/locales/t-key';

import { applyListParams } from './list';
import { rpc, unwrap, supabase, unwrapList } from './client';

// ----------------------------------------------------------------------
// Inventory (see supabase/migrations/*_inventory.sql).
// Stock never changes through table writes: every change is an RPC that posts
// movements to the ledger. Lists read the *_list views (filtered by stock.view
// and location access on the server; costs only with products.view_cost).
// ----------------------------------------------------------------------

export const stockKeys = {
  all: ['stock'],
  levels: (params) => ['stock', 'levels', params],
  movements: (params) => ['stock', 'movements', params],
  adjustments: (params) => ['stock', 'adjustments', params],
  adjustment: (id) => ['stock', 'adjustment', id],
  adjustmentLines: (id) => ['stock', 'adjustment-lines', id],
  transfers: (params) => ['stock', 'transfers', params],
  transfer: (id) => ['stock', 'transfer', id],
  transferItems: (id) => ['stock', 'transfer-items', id],
  counts: (params) => ['stock', 'counts', params],
  count: (id) => ['stock', 'count', id],
  countItems: (params) => ['stock', 'count-items', params],
  variantSearch: (q, locationId) => ['stock', 'variant-search', q, locationId],
  variant: (id) => ['stock', 'variant', id],
  onHand: (locationId, variantIds) => ['stock', 'on-hand', locationId, variantIds],
  destinations: ['stock', 'destinations'],
};

// labels are translation keys (inventory namespace): show them with t(label)
export const MOVEMENT_TYPES = {
  adjustment: tKey('Adjustment'),
  transfer_out: tKey('Transfer out'),
  transfer_in: tKey('Transfer in'),
  count_correction: tKey('Count correction'),
  sale: tKey('Sale'),
  sale_void: tKey('Sale voided'),
  refund: tKey('Refund'),
  service_consumption: tKey('Used by a service'),
  purchase_receipt: tKey('Purchase received'),
  purchase_return: tKey('Returned to supplier'),
};

/** Adjustment reasons, with the direction they usually go (the UI's default sign). */
export const ADJUSTMENT_REASONS = {
  opening_stock: { label: tKey('Opening stock'), direction: 'in' },
  received: { label: tKey('Received (no purchase order)'), direction: 'in' },
  returned: { label: tKey('Returned by a customer'), direction: 'in' },
  found: { label: tKey('Found'), direction: 'in' },
  damaged: { label: tKey('Damaged'), direction: 'out' },
  expired: { label: tKey('Expired'), direction: 'out' },
  lost: { label: tKey('Lost'), direction: 'out' },
  theft: { label: tKey('Theft'), direction: 'out' },
  internal_use: { label: tKey('Used in the business'), direction: 'out' },
  correction: { label: tKey('Correction'), direction: 'either' },
  other: { label: tKey('Other (say why)'), direction: 'either' },
};

export const STOCK_STATUSES = {
  ok: { label: tKey('In stock'), color: 'success' },
  low: { label: tKey('Low'), color: 'warning' },
  out: { label: tKey('Out of stock'), color: 'default' },
  negative: { label: tKey('Negative'), color: 'error' },
};

export const TRANSFER_STATUSES = {
  draft: { label: tKey('Draft'), color: 'default' },
  sent: { label: tKey('In transit'), color: 'info' },
  received: { label: tKey('Received'), color: 'success' },
  cancelled: { label: tKey('Cancelled'), color: 'error' },
};

export const COUNT_STATUSES = {
  open: { label: tKey('Counting'), color: 'info' },
  posted: { label: tKey('Posted'), color: 'success' },
  cancelled: { label: tKey('Cancelled'), color: 'error' },
};

// ----------------------------------------------------------------------
// Stock levels
// ----------------------------------------------------------------------

/**
 * One row per stocked variant × location.
 * params.filters: { locationId?, variantId?, categoryIds?, brand?, status?: ok|low|out|negative|reorder }
 */
export async function fetchStockLevels(params) {
  const { filters = {} } = params;

  let query = supabase
    .from('stock_level_list')
    .select(
      'id, variant_id, product_id, product_name, variant_title, label, sku, category_name, brand_name, is_active, location_id, location_name, location_code, on_hand, reorder_point, reorder_qty, last_movement_at, below_reorder_point, stock_status, unit_cost, stock_value',
      { count: 'exact' }
    );

  if (filters.locationId) query = query.eq('location_id', filters.locationId);
  if (filters.variantId) query = query.eq('variant_id', filters.variantId);
  if (filters.brand) query = query.eq('brand_id', filters.brand);
  if (filters.categoryIds?.length) query = query.in('category_id', filters.categoryIds);
  if (filters.status === 'reorder') query = query.eq('below_reorder_point', true);
  else if (filters.status) query = query.eq('stock_status', filters.status);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: [
        'label',
        'location_name',
        'on_hand',
        'reorder_point',
        'stock_value',
        'last_movement_at',
      ],
      defaultSort: { field: 'label', direction: 'asc' },
    })
  );
}

/** { [variantId]: on hand } at one location (missing = never stocked there = 0). */
export async function fetchOnHand(locationId, variantIds) {
  if (!locationId || !variantIds?.length) return {};
  const rows = unwrap(
    await supabase
      .from('stock_levels')
      .select('variant_id, on_hand')
      .eq('location_id', locationId)
      .in('variant_id', variantIds)
  );
  return Object.fromEntries(rows.map((r) => [r.variant_id, Number(r.on_hand)]));
}

/** [{ variant_id, location_id, reorder_point, reorder_qty }] */
export async function setReorderLevels(items) {
  return rpc('set_reorder_levels', { p_items: items });
}

// ----------------------------------------------------------------------
// Movements (ledger)
// ----------------------------------------------------------------------

/** params.filters: { locationId?, variant?, type?, referenceId? } */
export async function fetchStockMovements(params) {
  const { filters = {} } = params;

  let query = supabase
    .from('stock_movement_list')
    .select(
      'id, created_at, variant_id, product_id, label, sku, location_id, location_name, type, reason, quantity, on_hand_after, unit_cost, currency, reference_type, reference_id, reference_number, note, staff_name',
      { count: 'exact' }
    );

  if (filters.locationId) query = query.eq('location_id', filters.locationId);
  if (filters.variant) query = query.eq('variant_id', filters.variant);
  if (filters.type) query = query.eq('type', filters.type);
  if (filters.referenceId) query = query.eq('reference_id', filters.referenceId);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['created_at', 'label', 'quantity'],
      defaultSort: { field: 'created_at', direction: 'desc' },
    })
  );
}

/** Name of a variant ("Argan Oil · 50ml") for headings and filter chips. */
export async function fetchVariantLabel(variantId) {
  const v = unwrap(
    await supabase
      .from('product_variants')
      .select('id, title, sku, product:products!product_id(id, name)')
      .eq('id', variantId)
      .maybeSingle()
  );
  if (!v) return null;
  return {
    id: v.id,
    sku: v.sku,
    productId: v.product?.id,
    label: v.title ? `${v.product?.name} · ${v.title}` : v.product?.name,
  };
}

// ----------------------------------------------------------------------
// Adjustments
// ----------------------------------------------------------------------

/** params.filters: { locationId?, reason? } */
export async function fetchStockAdjustments(params) {
  const { filters = {} } = params;

  let query = supabase
    .from('stock_adjustment_list')
    .select(
      'id, number, created_at, location_id, location_name, reason, note, staff_name, line_count, units_in, units_out, value_change',
      { count: 'exact' }
    );

  if (filters.locationId) query = query.eq('location_id', filters.locationId);
  if (filters.reason) query = query.eq('reason', filters.reason);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['created_at', 'number', 'location_name'],
      defaultSort: { field: 'created_at', direction: 'desc' },
    })
  );
}

export async function fetchStockAdjustment(id) {
  return unwrap(
    await supabase
      .from('stock_adjustment_list')
      .select(
        'id, number, created_at, location_id, location_name, reason, note, staff_name, line_count, units_in, units_out, value_change'
      )
      .eq('id', id)
      .maybeSingle()
  );
}

/** The lines (movements) of one adjustment. */
export async function fetchAdjustmentLines(adjustmentId) {
  return unwrap(
    await supabase
      .from('stock_movement_list')
      .select('id, variant_id, label, sku, quantity, on_hand_after, unit_cost, note')
      .eq('reference_type', 'stock_adjustment')
      .eq('reference_id', adjustmentId)
      .order('label')
  );
}

/**
 * items: [{ variant_id, quantity } | { variant_id, set_to }, note? ]
 * Returns { id, number, movements, negative: [labels now below zero] }.
 */
export async function adjustStock({ locationId, reason, note, items }) {
  return rpc('adjust_stock', {
    p_location_id: locationId,
    p_reason: reason,
    p_items: items,
    p_note: note || null,
  });
}

// ----------------------------------------------------------------------
// Transfers
// ----------------------------------------------------------------------

const TRANSFER_FIELDS =
  'id, number, status, from_location_id, from_location_name, to_location_id, to_location_name, note, created_at, created_by_name, sent_at, sent_by_name, received_at, received_by_name, receive_note, cancelled_at, cancel_reason, item_count, quantity, quantity_received, discrepancies, at_from, at_to';

/** params.filters: { status?, locationId? (either end), direction?: 'out'|'in' (relative to locationId) } */
export async function fetchStockTransfers(params) {
  const { filters = {} } = params;

  let query = supabase.from('stock_transfer_list').select(TRANSFER_FIELDS, { count: 'exact' });

  if (filters.status) query = query.eq('status', filters.status);
  if (filters.locationId) {
    if (filters.direction === 'out') query = query.eq('from_location_id', filters.locationId);
    else if (filters.direction === 'in') query = query.eq('to_location_id', filters.locationId);
    else
      query = query.or(
        `from_location_id.eq.${filters.locationId},to_location_id.eq.${filters.locationId}`
      );
  }

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['created_at', 'number', 'sent_at', 'received_at'],
      defaultSort: { field: 'created_at', direction: 'desc' },
    })
  );
}

export async function fetchStockTransfer(id) {
  return unwrap(
    await supabase.from('stock_transfer_list').select(TRANSFER_FIELDS).eq('id', id).maybeSingle()
  );
}

export async function fetchStockTransferItems(transferId) {
  return unwrap(
    await supabase
      .from('stock_transfer_item_list')
      .select(
        'id, variant_id, product_id, label, sku, quantity, quantity_received, discrepancy, from_on_hand'
      )
      .eq('transfer_id', transferId)
      .order('label')
      .order('id')
  );
}

/** Every active location (stock can go anywhere). */
export async function fetchTransferDestinations() {
  return rpc('transfer_destinations');
}

/** { id?, from_location_id, to_location_id, note, items: [{ variant_id, quantity }] } → { id, number } */
export async function saveStockTransfer(transfer) {
  return rpc('save_stock_transfer', { p_transfer: transfer });
}

/** → { id, number, negative: [labels] } */
export async function sendStockTransfer(id) {
  return rpc('send_stock_transfer', { p_transfer_id: id });
}

/** items: [{ item_id, quantity_received }] → { id, number, discrepancies } */
export async function receiveStockTransfer({ id, items, note }) {
  return rpc('receive_stock_transfer', {
    p_transfer_id: id,
    p_items: items ?? null,
    p_note: note || null,
  });
}

export async function cancelStockTransfer({ id, reason }) {
  return rpc('cancel_stock_transfer', { p_transfer_id: id, p_reason: reason || null });
}

// ----------------------------------------------------------------------
// Counts
// ----------------------------------------------------------------------

const COUNT_FIELDS =
  'id, number, location_id, location_name, scope, blind, category_id, category_name, status, note, created_at, created_by_name, posted_at, posted_by_name, cancelled_at, item_count, counted_count, corrections, units_added, units_removed';

/** params.filters: { status?, locationId? } */
export async function fetchStockCounts(params) {
  const { filters = {} } = params;

  let query = supabase.from('stock_count_list').select(COUNT_FIELDS, { count: 'exact' });

  if (filters.status) query = query.eq('status', filters.status);
  if (filters.locationId) query = query.eq('location_id', filters.locationId);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['created_at', 'number', 'posted_at'],
      defaultSort: { field: 'created_at', direction: 'desc' },
    })
  );
}

export async function fetchStockCount(id) {
  return unwrap(
    await supabase.from('stock_count_list').select(COUNT_FIELDS).eq('id', id).maybeSingle()
  );
}

/**
 * Lines of a count (server-side list).
 * params.filters: { countId, state?: 'counted'|'uncounted'|'variance' }
 */
export async function fetchStockCountItems(params) {
  const { filters = {} } = params;

  let query = supabase
    .from('stock_count_item_list')
    .select('id, variant_id, product_id, label, sku, counted_qty, counted_at, expected, variance', {
      count: 'exact',
    })
    .eq('count_id', filters.countId);

  if (filters.state === 'counted') query = query.not('counted_qty', 'is', null);
  if (filters.state === 'uncounted') query = query.is('counted_qty', null);
  if (filters.state === 'variance') query = query.neq('variance', 0);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['label', 'sku', 'counted_qty', 'counted_at', 'variance'],
      defaultSort: { field: 'label', direction: 'asc' },
    })
  );
}

/** One line of a count, or null if the item isn't on it yet. */
export async function fetchStockCountItem(countId, variantId) {
  return unwrap(
    await supabase
      .from('stock_count_item_list')
      .select('id, variant_id, label, counted_qty, expected, variance')
      .eq('count_id', countId)
      .eq('variant_id', variantId)
      .maybeSingle()
  );
}

/** → { id, number, items } */
export async function startStockCount({ locationId, scope, blind, note, categoryId, variantIds }) {
  return rpc('start_stock_count', {
    p_location_id: locationId,
    p_scope: scope,
    p_blind: !!blind,
    p_note: note || null,
    p_category_id: categoryId || null,
    p_variant_ids: variantIds?.length ? variantIds : null,
  });
}

/** items: [{ variant_id, counted_qty (null clears) }] → lines changed */
export async function saveStockCount({ id, items }) {
  return rpc('save_stock_count', { p_count_id: id, p_items: items });
}

/** → { corrections, units_added, units_removed, uncounted } */
export async function postStockCount(id) {
  return rpc('post_stock_count', { p_count_id: id });
}

export async function cancelStockCount(id) {
  return rpc('cancel_stock_count', { p_count_id: id });
}

// ----------------------------------------------------------------------
// Picking variants (exact barcode / SKU first, then by name)
// ----------------------------------------------------------------------

/** → [{ variant_id, product_id, label, sku, exact, on_hand (at locationId), is_active }] */
export async function findStockVariants(q, { locationId, limit = 20 } = {}) {
  return rpc('search_stock_variants', {
    p_q: q?.trim() ? q.trim() : null,
    p_location_id: locationId || null,
    p_limit: limit,
  });
}
