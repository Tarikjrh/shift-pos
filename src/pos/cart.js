import { roundTo } from 'src/money';

// ----------------------------------------------------------------------

/**
 * Prices a cart exactly like the database does (private.price_sale in
 * supabase/migrations/*_pos.sql), so the till shows the total the server will charge.
 * complete_sale refuses a sale whose total differs from `expected_total`.
 *
 * items: [{ key, variantId, quantity, listPrice, unitPrice?, discountType?, discountValue?,
 *           taxRate?, staffId?, note? }]
 *   unitPrice null/undefined = listPrice (the price at this location)
 *   discountType: 'percent' | 'amount'
 *   taxRate: percent, or null when tax is off / the item has none
 * cartDiscount: { type: 'percent' | 'amount', value } | null
 *
 * Per line: gross = round(qty × price); the line discount is round(gross × % / 100) or the
 * amount (at most gross). The cart discount comes off what is left, shared in proportion
 * (the last line takes the rounding). Tax per line on what's left: included
 * (net × r / (100 + r)) or added (net × r / 100).
 */
export function priceCart({
  items = [],
  cartDiscount = null,
  taxEnabled = false,
  pricesIncludeTax = true,
  decimals = 2,
}) {
  const r = (v) => roundTo(v, decimals);

  const lines = items.map((item, index) => {
    const quantity = roundTo(Number(item.quantity) || 0, 4);
    const listPrice = r(Number(item.listPrice) || 0);
    const unitPrice =
      item.unitPrice === null || item.unitPrice === undefined || item.unitPrice === ''
        ? listPrice
        : r(Number(item.unitPrice));
    const gross = r(quantity * unitPrice);

    let lineDiscount = 0;
    const value = Number(item.discountValue) || 0;
    if (item.discountType === 'percent' && value) lineDiscount = r((gross * value) / 100);
    if (item.discountType === 'amount' && value) lineDiscount = Math.min(r(value), gross);

    return {
      ...item,
      lineNo: index + 1,
      quantity,
      listPrice,
      unitPrice,
      priceOverridden: unitPrice !== listPrice,
      gross,
      lineDiscount,
      after: r(gross - lineDiscount),
      taxRate:
        taxEnabled && item.taxRate !== null && item.taxRate !== undefined
          ? Number(item.taxRate)
          : null,
    };
  });

  const sumAfter = r(lines.reduce((sum, l) => sum + l.after, 0));

  let cartDiscountAmount = 0;
  const cartValue = Number(cartDiscount?.value) || 0;
  if (cartDiscount?.type === 'percent' && cartValue)
    cartDiscountAmount = r((sumAfter * cartValue) / 100);
  if (cartDiscount?.type === 'amount' && cartValue)
    cartDiscountAmount = Math.min(r(cartValue), sumAfter);

  const lastWithValue = lines.reduce((last, l) => (l.after > 0 ? l.lineNo : last), 0);
  let shared = 0;

  const priced = lines.map((l) => {
    let share = 0;
    if (cartDiscountAmount && sumAfter && l.after > 0) {
      share =
        l.lineNo === lastWithValue
          ? r(cartDiscountAmount - shared)
          : r((cartDiscountAmount * l.after) / sumAfter);
      if (l.lineNo !== lastWithValue) shared = r(shared + share);
    }

    const net = r(l.after - share);
    let tax = 0;
    if (l.taxRate !== null) {
      tax = pricesIncludeTax
        ? r((net * l.taxRate) / (100 + l.taxRate))
        : r((net * l.taxRate) / 100);
    }
    const total = r(net + (pricesIncludeTax ? 0 : tax));

    return {
      ...l,
      cartDiscount: share,
      net,
      tax,
      total,
      discountPercent: l.gross > 0 ? roundTo(((l.lineDiscount + share) * 100) / l.gross, 4) : 0,
    };
  });

  const sum = (key) => r(priced.reduce((s, l) => s + l[key], 0));
  const lineDiscountTotal = sum('lineDiscount');

  return {
    lines: priced,
    itemCount: roundTo(
      priced.reduce((s, l) => s + l.quantity, 0),
      4
    ),
    subtotal: sum('gross'),
    lineDiscountTotal,
    cartDiscountAmount,
    discountTotal: r(lineDiscountTotal + cartDiscountAmount),
    taxTotal: sum('tax'),
    total: sum('total'),
    maxDiscountPercent: priced.reduce((m, l) => Math.max(m, l.discountPercent), 0),
    priceOverridden: priced.some((l) => l.priceOverridden),
    hasDiscount: lineDiscountTotal + cartDiscountAmount > 0,
  };
}

/**
 * Manager permissions a priced cart needs that the cashier lacks:
 * ['pos.discount.apply', 'pos.discount.override_limit', 'pos.price.override'] (some of them).
 */
export function requiredApprovals(priced, { can, maxDiscountPercent = 0 }) {
  const needed = [];
  if (priced.hasDiscount) {
    if (!can('pos.discount.apply')) needed.push('pos.discount.apply');
    if (priced.maxDiscountPercent > maxDiscountPercent && !can('pos.discount.override_limit')) {
      needed.push('pos.discount.override_limit');
    }
  }
  if (priced.priceOverridden && !can('pos.price.override')) needed.push('pos.price.override');
  return needed;
}

/** The sale as complete_sale / hold_sale expect it. */
export function salePayload(cart, priced, { payments = [], change = [], approvals = {} } = {}) {
  return {
    id: cart.id,
    client_id: cart.client?.id ?? null,
    note: cart.note || null,
    items: cart.items.map((item) => ({
      variant_id: item.variantId,
      quantity: item.quantity,
      unit_price: item.unitPrice ?? null,
      discount_type: item.discountValue ? item.discountType : null,
      discount_value: item.discountValue ? Number(item.discountValue) : null,
      staff_id: item.staffId ?? null,
      note: item.note || null,
    })),
    cart_discount: cart.cartDiscount?.value ? cart.cartDiscount : null,
    discount_reason: cart.discountReason || null,
    payments: payments.map((p) => ({
      method: p.method,
      currency: p.currency,
      amount: p.amount,
      reference: p.reference || null,
    })),
    change: change
      .filter((c) => c.amount > 0)
      .map((c) => ({ currency: c.currency, amount: c.amount })),
    approvals,
    expected_total: priced.total,
  };
}
