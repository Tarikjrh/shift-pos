import { formatMoney, roundToStep } from 'src/money';

// ----------------------------------------------------------------------

/**
 * Receipts and Z-reports as standalone HTML for hardware.printReceipt() (thermal
 * 80 mm / 58 mm paper, or any printer through the print dialog). Pure: data in, HTML out.
 */

const METHOD_LABELS = { cash: 'Cash', card: 'Card', transfer: 'Transfer', other: 'Other' };

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const nl2br = (text) => escapeHtml(text).replace(/\n/g, '<br>');

function currencyOf(code, currencies) {
  const c = currencies.find((x) => x.code === code);
  return {
    code,
    decimals: c ? Number(c.decimals) : 2,
    cashRounding: Number(c?.cash_rounding ?? c?.cashRounding ?? 0.01),
    symbol: c?.symbol,
  };
}

function money(amount, code, currencies) {
  return escapeHtml(formatMoney(Number(amount), currencyOf(code, currencies)));
}

function qty(value) {
  return escapeHtml(String(Number(value)));
}

function dateTime(value) {
  if (!value) return '';
  return escapeHtml(
    new Date(value).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  );
}

function page(body, { width = 80, title = 'Receipt' } = {}) {
  const inner = width === 58 ? '48mm' : '72mm';
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  @page { size: ${width}mm auto; margin: 4mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 12px/1.35 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #000; }
  .r { width: ${inner}; margin: 0 auto; }
  .c { text-align: center; }
  .b { font-weight: 700; }
  .s { font-size: 11px; }
  .big { font-size: 16px; font-weight: 700; }
  .logo { max-width: 60%; max-height: 22mm; display: block; margin: 0 auto 2mm; }
  hr { border: 0; border-top: 1px dashed #000; margin: 2mm 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 0.4mm 0; vertical-align: top; }
  td.n { text-align: right; white-space: nowrap; padding-left: 2mm; }
</style></head>
<body><div class="r">${body}</div></body></html>`;
}

function row(label, value, cls = '') {
  return `<tr class="${cls}"><td>${label}</td><td class="n">${value}</td></tr>`;
}

function receiptHeader({ business = {}, location = {} }, logoUrl) {
  return [
    logoUrl ? `<img class="logo" src="${escapeHtml(logoUrl)}" alt="">` : '',
    `<div class="c big">${escapeHtml(business.name)}</div>`,
    location.name && location.name !== business.name
      ? `<div class="c">${escapeHtml(location.name)}</div>`
      : '',
    location.address || business.address
      ? `<div class="c s">${nl2br(location.address || business.address)}</div>`
      : '',
    location.phone || business.phone
      ? `<div class="c s">${escapeHtml(location.phone || business.phone)}</div>`
      : '',
    business.tax_number ? `<div class="c s">Tax no. ${escapeHtml(business.tax_number)}</div>` : '',
    location.receipt_header ? `<div class="c s">${nl2br(location.receipt_header)}</div>` : '',
  ].join('');
}

/**
 * receipt: what public.sale_receipt() returns.
 * options: { logoUrl, width: 80 | 58, copy: a reprint (says COPY, shows refunds / the void) }
 */
export function buildReceiptHtml(receipt, { logoUrl = null, width = 80, copy = false } = {}) {
  const { sale, location = {}, register, cashier, client } = receipt;
  const currencies = receipt.currencies ?? [];
  const base = sale.currency;
  const m = (amount, code = base) => money(amount, code, currencies);

  const header = receiptHeader(receipt, logoUrl);

  const banner = [
    copy ? '<div class="c b">COPY</div>' : '',
    sale.status === 'voided'
      ? `<div class="c big">VOIDED</div>${sale.void_reason ? `<div class="c s">${escapeHtml(sale.void_reason)}</div>` : ''}`
      : '',
  ].join('');

  const refunds = copy
    ? (receipt.refunds ?? [])
        .map((f) =>
          row(`Refund ${escapeHtml(f.number)} · ${dateTime(f.created_at)}`, `-${m(f.total)}`, 's')
        )
        .join('')
    : '';

  const meta = `<table class="s">
    ${row(`Receipt <span class="b">${escapeHtml(sale.number)}</span>`, dateTime(sale.completed_at))}
    ${row(escapeHtml(register?.name ?? ''), escapeHtml(cashier?.name ?? ''))}
    ${client ? row('Client', escapeHtml(client.name)) : ''}
  </table>`;

  const items = (receipt.items ?? [])
    .map((i) => {
      const name = i.variant_title ? `${i.name} · ${i.variant_title}` : i.name;
      const discount =
        Number(i.line_discount) > 0
          ? `<tr class="s"><td>&nbsp;&nbsp;Discount${
              i.discount_type === 'percent' ? ` ${qty(i.discount_value)}%` : ''
            }</td><td class="n">-${m(i.line_discount)}</td></tr>`
          : '';
      return `<tr><td colspan="2">${escapeHtml(name)}</td></tr>
        <tr class="s"><td>&nbsp;&nbsp;${qty(i.quantity)} × ${m(i.unit_price)}</td><td class="n">${m(
          Number(i.quantity) * Number(i.unit_price)
        )}</td></tr>${discount}`;
    })
    .join('');

  const totals = [
    Number(sale.discount_total) > 0 ? row('Subtotal', m(sale.subtotal)) : '',
    Number(sale.cart_discount_amount) > 0
      ? row(
          `Discount${sale.discount_reason ? ` (${escapeHtml(sale.discount_reason)})` : ''}`,
          `-${m(sale.cart_discount_amount)}`
        )
      : '',
    sale.tax_enabled && Number(sale.tax_total) > 0
      ? row(sale.prices_include_tax ? 'Tax included' : 'Tax', m(sale.tax_total))
      : '',
    row('TOTAL', m(sale.total), 'big'),
  ].join('');

  // the total in the other currencies at the sale's rates, rounded to their cash step
  // (what the till asked for)
  const others = Object.entries(sale.rates ?? {})
    .filter(([code]) => code !== base)
    .map(([code, rate]) => {
      const amount = roundToStep(
        Number(sale.total) * Number(rate),
        currencyOf(code, currencies).cashRounding
      );
      return row(`&nbsp;&nbsp;in ${escapeHtml(code)}`, m(amount, code));
    })
    .join('');

  const payments = (receipt.payments ?? [])
    .map((p) =>
      row(
        `${METHOD_LABELS[p.method] ?? p.method} ${escapeHtml(p.currency)}`,
        m(p.amount, p.currency)
      )
    )
    .join('');
  const change = (receipt.change ?? [])
    .map((c) => row(`Change ${escapeHtml(c.currency)}`, m(c.amount, c.currency), 'b'))
    .join('');

  const rates = Object.entries(sale.rates ?? {})
    .filter(([code]) => code !== base)
    .map(([code, rate]) => `1 ${escapeHtml(base)} = ${m(rate, code)}`)
    .join(' · ');

  const body = `${header}<hr>${banner}${meta}<hr>
    <table>${items}</table><hr>
    <table>${totals}${others}</table><hr>
    <table>${payments}${change}</table>
    ${refunds ? `<hr><table>${refunds}${row('Refunded', `-${m(sale.refunded_total)}`, 'b')}</table>` : ''}
    ${rates ? `<div class="c s" style="margin-top:2mm">Rate: ${rates}</div>` : ''}
    ${sale.note ? `<div class="s" style="margin-top:2mm">${nl2br(sale.note)}</div>` : ''}
    ${location.receipt_footer ? `<hr><div class="c s">${nl2br(location.receipt_footer)}</div>` : ''}
    <div class="c s" style="margin-top:3mm">Thank you!</div>`;

  return page(body, { width, title: `Receipt ${sale.number}` });
}

/**
 * A refund slip: receipt = what public.sale_receipt() returns, refundId = one of its refunds.
 * options: { logoUrl, width: 80 | 58 }
 */
export function buildRefundReceiptHtml(receipt, refundId, { logoUrl = null, width = 80 } = {}) {
  const { sale, location = {}, client } = receipt;
  const refund = (receipt.refunds ?? []).find((f) => f.id === refundId);
  if (!refund) throw new Error('That refund is not on this sale.');
  const currencies = receipt.currencies ?? [];
  const base = sale.currency;
  const m = (amount, code = base) => money(amount, code, currencies);

  const meta = `<table class="s">
    ${row(`Refund <span class="b">${escapeHtml(refund.number)}</span>`, dateTime(refund.created_at))}
    ${row('Sale', escapeHtml(sale.number))}
    ${refund.staff_name ? row('By', escapeHtml(refund.staff_name)) : ''}
    ${client ? row('Client', escapeHtml(client.name)) : ''}
  </table>`;

  const items = (refund.items ?? [])
    .map((i) => {
      const name = i.variant_title ? `${i.name} · ${i.variant_title}` : i.name;
      return `<tr><td colspan="2">${escapeHtml(name)}</td></tr>
        <tr class="s"><td>&nbsp;&nbsp;${qty(i.quantity)} returned</td><td class="n">-${m(i.amount)}</td></tr>`;
    })
    .join('');

  const paid = (refund.payments ?? [])
    .map((p) =>
      row(
        `${METHOD_LABELS[p.method] ?? p.method} ${escapeHtml(p.currency)} back`,
        m(p.amount, p.currency),
        'b'
      )
    )
    .join('');

  const body = `${receiptHeader(receipt, logoUrl)}<hr>
    <div class="c big">REFUND</div>${meta}<hr>
    <table>${items}</table><hr>
    <table>${row('TOTAL REFUNDED', `-${m(refund.total)}`, 'big')}</table><hr>
    <table>${paid || row('Nothing given back', '')}</table>
    ${refund.reason ? `<div class="s" style="margin-top:2mm">Reason: ${escapeHtml(refund.reason)}</div>` : ''}
    ${location.receipt_footer ? `<hr><div class="c s">${nl2br(location.receipt_footer)}</div>` : ''}`;

  return page(body, { width, title: `Refund ${refund.number}` });
}

/** report: what register_session_report() / close_register_session() return. */
export function buildSessionReportHtml(report, { currencies = [], width = 80 } = {}) {
  const { session, sales, base_currency: base } = report;
  const m = (amount, code = base) => money(amount, code, currencies);
  const title = session.status === 'closed' ? 'Z report' : 'X report (till still open)';

  const payments = (report.payments ?? [])
    .map((p) =>
      row(
        `${METHOD_LABELS[p.method] ?? p.method} ${escapeHtml(p.currency)} (${p.count})`,
        m(p.amount, p.currency)
      )
    )
    .join('');

  const cash = (report.cash ?? [])
    .map(
      (c) => `<tr><td colspan="2" class="b">${escapeHtml(c.currency)}</td></tr>
      ${row('&nbsp;&nbsp;Float', m(c.opening_float, c.currency))}
      ${row('&nbsp;&nbsp;Cash sales', m(c.cash_sales, c.currency))}
      ${Number(c.change_given) ? row('&nbsp;&nbsp;Change given', `-${m(c.change_given, c.currency)}`) : ''}
      ${Number(c.cash_refunds) ? row('&nbsp;&nbsp;Cash refunds', `-${m(c.cash_refunds, c.currency)}`) : ''}
      ${Number(c.cash_in) ? row('&nbsp;&nbsp;Cash in', m(c.cash_in, c.currency)) : ''}
      ${Number(c.cash_out) ? row('&nbsp;&nbsp;Cash out', `-${m(c.cash_out, c.currency)}`) : ''}
      ${row('&nbsp;&nbsp;Expected', m(c.expected, c.currency), 'b')}
      ${c.counted !== null && c.counted !== undefined ? row('&nbsp;&nbsp;Counted', m(c.counted, c.currency)) : ''}
      ${
        c.difference !== null && c.difference !== undefined
          ? row(
              `&nbsp;&nbsp;${Number(c.difference) < 0 ? 'Short' : Number(c.difference) > 0 ? 'Over' : 'Difference'}`,
              m(c.difference, c.currency),
              'b'
            )
          : ''
      }`
    )
    .join('');

  const refundPayments = (report.refund_payments ?? [])
    .map((p) =>
      row(
        `${METHOD_LABELS[p.method] ?? p.method} ${escapeHtml(p.currency)} (${p.count})`,
        `-${m(p.amount, p.currency)}`
      )
    )
    .join('');
  const refunds = report.refunds ?? { count: 0, total: 0 };
  const voids = report.voids ?? { count: 0, total: 0 };

  const moves = (report.cash_moves ?? [])
    .map((mv) =>
      row(
        `${escapeHtml(mv.reason)}${mv.staff_name ? ` · ${escapeHtml(mv.staff_name)}` : ''}`,
        m(mv.amount, mv.currency)
      )
    )
    .join('');

  const body = `<div class="c big">${escapeHtml(title)}</div>
    <div class="c">${escapeHtml(session.location_name)} · ${escapeHtml(session.register_name)}</div>
    <div class="c s">${escapeHtml(session.number)}</div><hr>
    <table class="s">
      ${row('Opened', `${dateTime(session.opened_at)}${session.opened_by_name ? ` · ${escapeHtml(session.opened_by_name)}` : ''}`)}
      ${session.closed_at ? row('Closed', `${dateTime(session.closed_at)}${session.closed_by_name ? ` · ${escapeHtml(session.closed_by_name)}` : ''}`) : ''}
    </table><hr>
    <table>
      ${row('Sales', escapeHtml(String(sales.count)))}
      ${row('Items', qty(sales.items))}
      ${Number(sales.discounts) ? row('Discounts', `-${m(sales.discounts)}`) : ''}
      ${Number(sales.tax) ? row('Tax', m(sales.tax)) : ''}
      ${row('Total sales', m(sales.total), 'b')}
      ${Number(sales.rounding) ? row('Cash rounding', m(sales.rounding)) : ''}
      ${Number(refunds.count) ? row(`Refunds (${refunds.count})`, `-${m(refunds.total)}`) : ''}
      ${Number(refunds.count) ? row('Net sales', m(Number(sales.total) - Number(refunds.total)), 'b') : ''}
      ${Number(voids.count) ? row(`Voided sales (${voids.count})`, m(voids.total), 's') : ''}
    </table><hr>
    <div class="b">Payments</div><table>${payments || row('None', '')}</table><hr>
    ${refundPayments ? `<div class="b">Refunds paid out</div><table>${refundPayments}</table><hr>` : ''}
    <div class="b">Cash drawer</div><table>${cash}</table>
    ${moves ? `<hr><div class="b">Cash in / out</div><table class="s">${moves}</table>` : ''}
    ${session.closing_note ? `<hr><div class="s">${nl2br(session.closing_note)}</div>` : ''}`;

  return page(body, { width, title: `${title} ${session.number}` });
}

/**
 * A test page for the hardware settings: checks the paper width (the framed box must print
 * with both side borders), Arabic text, a logo when there is one, and the cut.
 * info: { businessName, deviceName, printer, mode, width, logoUrl, printedAt }
 */
export function buildTestReceiptHtml({
  businessName = '',
  deviceName = '',
  printer = '',
  mode = '',
  width = 80,
  logoUrl = null,
  printedAt = new Date(),
} = {}) {
  const body = [
    logoUrl ? `<img class="logo" src="${escapeHtml(logoUrl)}" alt="">` : '',
    `<div class="c big">Printer test</div>`,
    businessName ? `<div class="c">${escapeHtml(businessName)}</div>` : '',
    `<div class="c s">${dateTime(printedAt)}</div>`,
    '<hr>',
    '<table>',
    deviceName ? row('Till', escapeHtml(deviceName)) : '',
    row('Printer', escapeHtml(printer || 'System default')),
    mode ? row('Mode', escapeHtml(mode)) : '',
    row('Paper', `${width} mm`),
    '</table>',
    '<hr>',
    // both side borders must print: then nothing is cut off at the edges
    `<div class="c b" style="border: 2px solid #000; padding: 1mm 0">|&lt; ${width === 58 ? 48 : 72} mm &gt;|</div>`,
    '<table>',
    row('Shampoo 250ml', '$10.00'),
    row('Hair cut', 'LBP 1,790,000'),
    row('<span class="b">Total</span>', '<span class="b">$30.00</span>', 'b'),
    '</table>',
    '<hr>',
    '<div class="c" dir="rtl" lang="ar">شكراً لزيارتكم — اختبار الطابعة</div>',
    '<div class="c s">Merci de votre visite</div>',
    '<hr>',
    '<div class="c s">If this is readable and nothing is cut off, printing works.</div>',
  ].join('');

  return page(body, { width, title: 'Printer test' });
}
