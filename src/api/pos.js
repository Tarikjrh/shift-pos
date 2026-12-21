// i18n-namespace: till
import { tKey } from 'src/locales/t-key';
import { getTillDevice } from 'src/tenant';

import { rpc, unwrap, supabase } from './client';

// ----------------------------------------------------------------------
// The till (see supabase/migrations/*_pos.sql). Every call carries this device's till
// token: sales and cash belong to a registered till and its open session.
// ----------------------------------------------------------------------

export const posKeys = {
  all: ['pos'],
  context: ['pos', 'context'],
  products: (params) => ['pos', 'products', params],
  variants: (productId) => ['pos', 'variants', productId],
  held: ['pos', 'held'],
  receipt: (saleId) => ['pos', 'receipt', saleId],
  session: (id) => ['pos', 'session', id],
};

// labels are translation keys (till namespace): show them with t(label)
export const PAYMENT_METHODS = {
  cash: { label: tKey('Cash'), icon: 'solar:wad-of-money-bold' },
  card: { label: tKey('Card'), icon: 'solar:card-bold' },
  transfer: { label: tKey('Transfer'), icon: 'solar:transfer-horizontal-bold-duotone' },
  other: { label: tKey('Other'), icon: 'solar:bill-list-bold' },
};

const token = () => getTillDevice()?.token ?? null;

/** { register, location, business, me, session (X report or null) } */
export const fetchPosContext = () => rpc('pos_context', { p_token: token() });

export const fetchPosProducts = ({ q = '', categoryId = null, limit = 60 } = {}) =>
  rpc('pos_products', {
    p_token: token(),
    p_q: q || null,
    p_category_id: categoryId,
    p_limit: limit,
    p_offset: 0,
  });

export const fetchPosVariants = (productId) =>
  rpc('pos_variants', { p_token: token(), p_product_id: productId, p_code: null });

/** The variant a scanned barcode / typed SKU points to, or null. */
export async function lookupPosCode(code) {
  const rows = await rpc('pos_variants', { p_token: token(), p_product_id: null, p_code: code });
  return rows?.[0] ?? null;
}

/** Today's data here for the variants of a held cart. */
export const fetchPosCartVariants = (variantIds) =>
  rpc('pos_cart_variants', { p_token: token(), p_variant_ids: variantIds });

export const openRegisterSession = ({ floats, note }) =>
  rpc('open_register_session', { p_token: token(), p_floats: floats, p_note: note || null });

export const registerCashMove = ({ currency, amount, reason, note }) =>
  rpc('register_cash_move', {
    p_token: token(),
    p_currency: currency,
    p_amount: amount,
    p_reason: reason,
    p_note: note || null,
  });

export const closeRegisterSession = ({ counts, note }) =>
  rpc('close_register_session', { p_token: token(), p_counts: counts, p_note: note || null });

export const fetchRegisterSessionReport = (sessionId) =>
  rpc('register_session_report', { p_session_id: sessionId });

export const holdSale = (sale) => rpc('hold_sale', { p_token: token(), p_sale: sale });

export const fetchHeldSales = () => rpc('held_sales', { p_token: token() });

export const discardHeldSale = (saleId) =>
  rpc('discard_held_sale', { p_token: token(), p_sale_id: saleId });

/** Idempotent: sending the same sale id again returns the sale already made. */
export const completeSale = (sale) => rpc('complete_sale', { p_token: token(), p_sale: sale });

export const fetchSaleReceipt = (saleId) => rpc('sale_receipt', { p_sale_id: saleId });

/** Completed sales of a client (what the caller may see), newest first. */
export async function fetchClientSales(clientId, limit = 50) {
  return unwrap(
    await supabase
      .from('sales')
      .select('id, number, status, completed_at, item_count, total, currency, location_id')
      .eq('client_id', clientId)
      .in('status', ['completed', 'refunded', 'partially_refunded', 'voided'])
      .order('completed_at', { ascending: false })
      .limit(limit)
  );
}
