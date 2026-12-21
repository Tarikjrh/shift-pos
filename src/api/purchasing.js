// i18n-namespace: purchasing
import { tKey } from 'src/locales/t-key';

import { applyListParams } from './list';
import { rpc, unwrap, supabase, unwrapList } from './client';
import { activeOnly, softDelete, restoreRecord } from './records';

// ----------------------------------------------------------------------
// Purchasing (see supabase/migrations/*_purchasing.sql).
// Suppliers and supplier products are table writes; orders, receiving and
// returns are RPCs (they move stock and money). Lists read the *_list views,
// which hide costs without products.view_cost / purchasing.manage.
// ----------------------------------------------------------------------

export const purchasingKeys = {
  all: ['purchasing'],
  suppliers: (params) => ['purchasing', 'suppliers', params],
  supplierOptions: ['purchasing', 'supplier-options'],
  supplier: (id) => ['purchasing', 'supplier', id],
  supplierVariants: (params) => ['purchasing', 'supplier-variants', params],
  orders: (params) => ['purchasing', 'orders', params],
  order: (id) => ['purchasing', 'order', id],
  orderItems: (id) => ['purchasing', 'order-items', id],
  receipts: (orderId) => ['purchasing', 'receipts', orderId],
  receiptItems: (id) => ['purchasing', 'receipt-items', id],
  returns: (params) => ['purchasing', 'returns', params],
  returnItems: (id) => ['purchasing', 'return-items', id],
  reorder: (locationId) => ['purchasing', 'reorder', locationId],
  supplierCosts: (supplierId, variantIds) => [
    'purchasing',
    'supplier-costs',
    supplierId,
    variantIds,
  ],
};

export const PURCHASE_ORDER_STATUSES = {
  draft: { label: tKey('Draft'), color: 'default' },
  ordered: { label: tKey('Ordered'), color: 'info' },
  partially_received: { label: tKey('Partly received'), color: 'warning' },
  received: { label: tKey('Received'), color: 'success' },
  closed: { label: tKey('Closed'), color: 'secondary' },
  cancelled: { label: tKey('Cancelled'), color: 'error' },
};

export const RETURN_REASONS = {
  damaged: tKey('Damaged'),
  wrong_item: tKey('Wrong item'),
  expired: tKey('Expired'),
  overstock: tKey('Overstock'),
  other: tKey('Other (say why)'),
};

// ----------------------------------------------------------------------
// Suppliers
// ----------------------------------------------------------------------

const SUPPLIER_FIELDS =
  'id, name, contact_name, phone, email, address, currency, payment_terms, notes, is_active, created_at, deleted_at, product_count, open_orders';

/** params.filters: { status?: 'active'|'inactive'|'deleted', currency? } */
export async function fetchSuppliers(params) {
  const { filters = {} } = params;
  let query = supabase.from('supplier_list').select(SUPPLIER_FIELDS, { count: 'exact' });

  query = filters.status === 'deleted' ? query.not('deleted_at', 'is', null) : activeOnly(query);
  if (filters.status === 'active') query = query.eq('is_active', true);
  if (filters.status === 'inactive') query = query.eq('is_active', false);
  if (filters.currency) query = query.eq('currency', filters.currency);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['name', 'currency', 'created_at', 'open_orders', 'product_count'],
      defaultSort: { field: 'name', direction: 'asc' },
    })
  );
}

/** Active suppliers for pickers: [{ id, name, currency }]. */
export async function fetchSupplierOptions() {
  return unwrap(
    await activeOnly(supabase.from('supplier_list').select('id, name, currency, is_active'))
      .eq('is_active', true)
      .order('name')
      .limit(500)
  );
}

export async function fetchSupplier(id) {
  return unwrap(
    await supabase.from('supplier_list').select(SUPPLIER_FIELDS).eq('id', id).maybeSingle()
  );
}

const supplierRow = (v) => ({
  name: v.name,
  contact_name: v.contact_name || null,
  phone: v.phone || null,
  email: v.email || null,
  address: v.address || null,
  currency: v.currency,
  payment_terms: v.payment_terms || null,
  notes: v.notes || null,
  is_active: v.is_active ?? true,
});

export async function createSupplier(values) {
  return unwrap(await supabase.from('suppliers').insert(supplierRow(values)).select('id').single());
}

export async function updateSupplier({ id, ...values }) {
  return unwrap(
    await supabase.from('suppliers').update(supplierRow(values)).eq('id', id).select('id').single()
  );
}

export const deleteSupplier = (id) => softDelete('suppliers', id);
export const restoreSupplier = (id) => restoreRecord('suppliers', id);

// ----------------------------------------------------------------------
// Supplier products
// ----------------------------------------------------------------------

/** params.filters: { supplierId?, variantId? } */
export async function fetchSupplierVariants(params) {
  const { filters = {} } = params;
  let query = supabase
    .from('supplier_variant_list')
    .select(
      'id, supplier_id, supplier_name, supplier_currency, variant_id, product_id, label, sku, supplier_sku, last_cost, last_cost_currency, last_received_at, pack_size, is_preferred',
      { count: 'exact' }
    );
  if (filters.supplierId) query = query.eq('supplier_id', filters.supplierId);
  if (filters.variantId) query = query.eq('variant_id', filters.variantId);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['label', 'supplier_name', 'last_received_at'],
      defaultSort: { field: 'label', direction: 'asc' },
    })
  );
}

/** { [variantId]: { last_cost, last_cost_currency, supplier_sku, pack_size } } for one supplier. */
export async function fetchSupplierCosts(supplierId, variantIds) {
  if (!supplierId || !variantIds?.length) return {};
  const rows = unwrap(
    await supabase
      .from('supplier_variant_list')
      .select('variant_id, last_cost, last_cost_currency, supplier_sku, pack_size')
      .eq('supplier_id', supplierId)
      .in('variant_id', variantIds)
  );
  return Object.fromEntries(rows.map((r) => [r.variant_id, r]));
}

export async function addSupplierVariant({
  supplierId,
  variantId,
  supplierSku,
  packSize,
  isPreferred,
}) {
  return unwrap(
    await supabase
      .from('supplier_variants')
      .insert({
        supplier_id: supplierId,
        variant_id: variantId,
        supplier_sku: supplierSku || null,
        pack_size: packSize || 1,
        is_preferred: !!isPreferred,
      })
      .select('id')
      .single()
  );
}

export async function updateSupplierVariant({ id, ...patch }) {
  return unwrap(
    await supabase.from('supplier_variants').update(patch).eq('id', id).select('id').single()
  );
}

/** Unlinks an item from a supplier (soft delete; needs purchasing.delete). */
export const removeSupplierVariant = (id) => softDelete('supplier_variants', id);

// ----------------------------------------------------------------------
// Purchase orders
// ----------------------------------------------------------------------

const ORDER_FIELDS =
  'id, number, status, supplier_id, supplier_name, location_id, location_name, currency, exchange_rate, expected_at, supplier_reference, note, created_at, created_by_name, ordered_at, ordered_by_name, closed_at, cancelled_at, cancel_reason, item_count, quantity, quantity_received, total, total_base, receipt_count';

/** params.filters: { locationId?, status? ('open' = draft/ordered/partly), supplier? } */
export async function fetchPurchaseOrders(params) {
  const { filters = {} } = params;
  let query = supabase.from('purchase_order_list').select(ORDER_FIELDS, { count: 'exact' });

  if (filters.locationId) query = query.eq('location_id', filters.locationId);
  if (filters.supplier) query = query.eq('supplier_id', filters.supplier);
  if (filters.status === 'open')
    query = query.in('status', ['draft', 'ordered', 'partially_received']);
  else if (filters.status) query = query.eq('status', filters.status);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: [
        'created_at',
        'number',
        'supplier_name',
        'expected_at',
        'ordered_at',
        'total_base',
      ],
      defaultSort: { field: 'created_at', direction: 'desc' },
    })
  );
}

export async function fetchPurchaseOrder(id) {
  return unwrap(
    await supabase.from('purchase_order_list').select(ORDER_FIELDS).eq('id', id).maybeSingle()
  );
}

export async function fetchPurchaseOrderItems(orderId) {
  return unwrap(
    await supabase
      .from('purchase_order_item_list')
      .select(
        'id, variant_id, product_id, label, sku, supplier_sku, quantity, quantity_received, quantity_remaining, unit_cost, line_total, on_hand'
      )
      .eq('purchase_order_id', orderId)
      .order('label')
      .order('id')
  );
}

/**
 * { id?, supplier_id, location_id, currency?, expected_at?, supplier_reference?, note?,
 *   items: [{ variant_id, quantity, unit_cost, supplier_sku? }] } → { id, number }
 */
export async function savePurchaseOrder(order) {
  return rpc('save_purchase_order', { p_order: order });
}

/** Places a draft with the supplier (fixes the exchange rate). */
export async function placePurchaseOrder(id) {
  return rpc('order_purchase_order', { p_order_id: id });
}

/** items: [{ item_id, quantity, unit_cost? }] → { id, number, status, lines } */
export async function receivePurchaseOrder({ id, items, supplierInvoice, note }) {
  return rpc('receive_purchase_order', {
    p_order_id: id,
    p_items: items,
    p_supplier_invoice: supplierInvoice || null,
    p_note: note || null,
  });
}

export async function closePurchaseOrder(id) {
  return rpc('close_purchase_order', { p_order_id: id });
}

export async function cancelPurchaseOrder({ id, reason }) {
  return rpc('cancel_purchase_order', { p_order_id: id, p_reason: reason || null });
}

/** Receipts of one order. */
export async function fetchPurchaseReceipts(orderId) {
  return unwrap(
    await supabase
      .from('purchase_receipt_list')
      .select(
        'id, number, created_at, currency, supplier_invoice, note, staff_name, item_count, quantity, total, total_base'
      )
      .eq('purchase_order_id', orderId)
      .order('created_at')
  );
}

export async function fetchPurchaseReceiptItems(receiptId) {
  return unwrap(
    await supabase
      .from('purchase_receipt_item_list')
      .select('id, variant_id, label, sku, quantity, unit_cost, unit_cost_base')
      .eq('receipt_id', receiptId)
      .order('label')
  );
}

// ----------------------------------------------------------------------
// Returns
// ----------------------------------------------------------------------

/** params.filters: { locationId?, supplier?, reason? } */
export async function fetchPurchaseReturns(params) {
  const { filters = {} } = params;
  let query = supabase
    .from('purchase_return_list')
    .select(
      'id, number, created_at, supplier_id, supplier_name, location_id, location_name, purchase_order_id, purchase_order_number, reason, note, currency, staff_name, item_count, quantity, total, total_base',
      { count: 'exact' }
    );

  if (filters.locationId) query = query.eq('location_id', filters.locationId);
  if (filters.supplier) query = query.eq('supplier_id', filters.supplier);
  if (filters.reason) query = query.eq('reason', filters.reason);

  return unwrapList(
    await applyListParams(query, {
      params,
      searchColumns: ['search'],
      sortable: ['created_at', 'number', 'supplier_name'],
      defaultSort: { field: 'created_at', direction: 'desc' },
    })
  );
}

export async function fetchPurchaseReturnItems(returnId) {
  return unwrap(
    await supabase
      .from('purchase_return_item_list')
      .select('id, variant_id, label, sku, quantity, unit_cost, unit_cost_base')
      .eq('return_id', returnId)
      .order('label')
  );
}

/**
 * { supplier_id, location_id, purchase_order_id?, reason, note?, currency?,
 *   items: [{ variant_id, quantity, unit_cost? }] } → { id, number, negative }
 */
export async function createPurchaseReturn(payload) {
  return rpc('create_purchase_return', { p_return: payload });
}

// ----------------------------------------------------------------------
// Reorder suggestions
// ----------------------------------------------------------------------

export async function fetchReorderSuggestions(locationId) {
  if (!locationId) return [];
  return rpc('reorder_suggestions', { p_location_id: locationId });
}

/** items: [{ variant_id, supplier_id, quantity }] → [{ id, number, supplier_id, lines }] */
export async function createReorderPurchaseOrders({ locationId, items }) {
  return rpc('create_reorder_purchase_orders', { p_location_id: locationId, p_items: items });
}
