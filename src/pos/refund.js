// i18n-namespace: sales
import { roundTo } from 'src/money';
import { fixedT } from 'src/locales/t-key';

import { settle, tenderFor } from './payment';

const t = fixedT('sales');

// ----------------------------------------------------------------------

/**
 * Refunds, with the same rules refund_sale applies on the server
 * (supabase/migrations/*_sales_management.sql). Same test numbers in src/pos/refund.test.js
 * and supabase/tests/database/80_sales.test.sql.
 */

/**
 * The share of a line amount (total or tax) for `qty` units when `alreadyQty` units
 * (worth `alreadyAmount`) were refunded before. The last units take what's left, so a line
 * refunded in pieces adds up to exactly the line. Mirrors private.refund_share.
 */
export function refundShare(lineAmount, lineQty, qty, alreadyQty, alreadyAmount, decimals = 2) {
  const left = roundTo(lineAmount - alreadyAmount, decimals);
  if (alreadyQty + qty >= lineQty) return left;
  return Math.min(roundTo((lineAmount * qty) / lineQty, decimals), left);
}

/** Units of a sale line still refundable. */
export function refundableQty(item) {
  return roundTo(Number(item.quantity) - Number(item.refunded_quantity ?? 0), 4);
}

/**
 * What a refund of these quantities gives back.
 *
 * items: sale_detail() lines ({ id, name, quantity, total, tax_amount, refunded_quantity,
 *        refunded_amount, refunded_tax })
 * quantities: { [itemId]: quantity to refund } (0 / blank = not refunded)
 *
 * Returns { lines: [{ id, quantity, amount, tax }], total, tax, errors: [text] }.
 */
export function priceRefund(items, quantities, decimals = 2) {
  const lines = [];
  const errors = [];

  items.forEach((item) => {
    const qty = Number(quantities?.[item.id]) || 0;
    if (qty <= 0) return;
    const left = refundableQty(item);
    if (qty > left) {
      errors.push(t('{{name}}: only {{left}} left to refund.', { name: item.name, left }));
      return;
    }
    const already = Number(item.refunded_quantity ?? 0);
    lines.push({
      id: item.id,
      quantity: qty,
      amount: refundShare(
        Number(item.total),
        Number(item.quantity),
        qty,
        already,
        Number(item.refunded_amount ?? 0),
        decimals
      ),
      tax: refundShare(
        Number(item.tax_amount ?? 0),
        Number(item.quantity),
        qty,
        already,
        Number(item.refunded_tax ?? 0),
        decimals
      ),
    });
  });

  return {
    lines,
    total: roundTo(
      lines.reduce((sum, l) => sum + l.amount, 0),
      decimals
    ),
    tax: roundTo(
      lines.reduce((sum, l) => sum + l.tax, 0),
      decimals
    ),
    errors,
  };
}

/**
 * Currencies at the sale's rates (its snapshot; a currency added since keeps today's rate).
 * Mirrors private.sale_rate. byCode: useCurrencies().byCode; rates: sale.rates.
 */
export function atSaleRates(byCode, rates = {}) {
  return Object.fromEntries(
    Object.entries(byCode).map(([code, currency]) => {
      const rate = Number(rates[code]);
      return [code, rate > 0 ? { ...currency, rate } : currency];
    })
  );
}

/**
 * Where the money given back stands: paid out - refund must be within the cash-rounding
 * tolerance (as for a sale). tenders: [{ method, currency, amount }].
 * Returns settle()'s result (dueBase = still to give back, overBase = too much).
 */
export function settleRefund({ totalBase, tenders, byCode, baseDecimals = 2 }) {
  return settle({ totalBase, payments: tenders, change: [], byCode, baseDecimals });
}

/** The amount to give back with this method and currency for `amountBase` (cash: its step). */
export function refundTenderFor(method, amountBase, currency) {
  return tenderFor(method, amountBase, currency);
}

/**
 * The tender to suggest: how the customer paid the most (method + currency), cash only when
 * a till session can hand it out.
 */
export function suggestRefundTender(payments = [], { cashAllowed = true, baseCode = 'USD' } = {}) {
  const usable = payments.filter((p) => cashAllowed || p.method !== 'cash');
  const top = [...usable].sort((a, b) => Number(b.amount_base) - Number(a.amount_base))[0];
  if (top) return { method: top.method, currency: top.currency };
  return { method: cashAllowed ? 'cash' : 'card', currency: baseCode };
}
