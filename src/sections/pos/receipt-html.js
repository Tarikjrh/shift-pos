// i18n-namespace: receipt
import { formatMoney, roundToStep } from 'src/money';

// ----------------------------------------------------------------------

/**
 * Receipts and Z-reports as standalone HTML for hardware.printReceipt() (thermal
 * 80 mm / 58 mm paper, or any printer through the print dialog). Pure: data in, HTML out.
 *
 * Language: every builder takes { t, lang }: `t` translates the 'receipt' namespace (English
 * text as keys; see receipt-i18n.js for the real one), `lang` sets the date format and the
 * direction (Arabic prints right to left). Without them the receipt is in English.
 */

/** English fallback for `t`: fills {{placeholders}}. */
export function plainT(key, vars = {}) {
  return String(key).replace(/{{\s*(\w+)\s*}}/g, (_m, name) => String(vars[name] ?? ''));
}

const DATE_LOCALES = { en: 'en-GB', fr: 'fr-FR', ar: 'ar-LB-u-nu-latn' };

/** The receipt's language: the client's, else the business's receipt language. */
export function receiptLanguage(receipt) {
  const lang = receipt?.client?.language || receipt?.business?.receipt_language || 'en';
  return DATE_LOCALES[lang] ? lang : 'en';
}

function methodLabel(method, t) {
  const labels = { cash: t('Cash'), card: t('Card'), transfer: t('Transfer'), other: t('Other') };
  return labels[method] ?? escapeHtml(method);
}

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

// <bdi>: an amount keeps its own order inside right-to-left text (a minus sign included)
function money(amount, code, currencies, sign = '') {
  return `<bdi>${sign}${escapeHtml(formatMoney(Number(amount), currencyOf(code, currencies)))}</bdi>`;
}

function qty(value) {
  return escapeHtml(String(Number(value)));
}

function dateTime(value, lang = 'en') {
  if (!value) return '';
  return escapeHtml(
    new Date(value).toLocaleString(DATE_LOCALES[lang] ?? 'en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  );
}

function page(body, { width = 80, title = 'Receipt', lang = 'en' } = {}) {
  const inner = width === 58 ? '48mm' : '72mm';
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  return `<!doctype html>
<html lang="${escapeHtml(lang)}" dir="${dir}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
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
  td.n { text-align: end; white-space: nowrap; padding-inline-start: 2mm; }
  .in { padding-inline-start: 2mm; }
</style></head>
<body><div class="r">${body}</div></body></html>`;
}

function row(label, value, cls = '') {
  return `<tr class="${cls}"><td>${label}</td><td class="n">${value}</td></tr>`;
}

function receiptHeader({ business = {}, location = {} }, logoUrl, t = plainT) {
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
    business.tax_number
      ? `<div class="c s">${t('Tax no. {{number}}', { number: `<bdi>${escapeHtml(business.tax_number)}</bdi>` })}</div>`
      : '',
    location.receipt_header ? `<div class="c s">${nl2br(location.receipt_header)}</div>` : '',
  ].join('');
}

/**
 * receipt: what public.sale_receipt() returns.
 * options: { logoUrl, width: 80 | 58, copy: a reprint (says COPY, shows refunds / the void),
 *            t, lang (see the top of this file) }
 */
export function buildReceiptHtml(
  receipt,
  { logoUrl = null, width = 80, copy = false, t = plainT, lang = 'en' } = {}
) {
  const { sale, location = {}, register, cashier, client } = receipt;
  const currencies = receipt.currencies ?? [];
  const base = sale.currency;
  const m = (amount, code = base) => money(amount, code, currencies);
  const mn = (amount, code = base) => money(amount, code, currencies, '-');
  const number = (value) => `<bdi>${escapeHtml(value)}</bdi>`;

  const header = receiptHeader(receipt, logoUrl, t);

  const banner = [
    copy ? `<div class="c b">${t('COPY')}</div>` : '',
    sale.status === 'voided'
      ? `<div class="c big">${t('VOIDED')}</div>${sale.void_reason ? `<div class="c s">${escapeHtml(sale.void_reason)}</div>` : ''}`
      : '',
  ].join('');

  const refunds = copy
    ? (receipt.refunds ?? [])
        .map((f) =>
          row(
            `${t('Refund {{number}}', { number: number(f.number) })} · ${dateTime(f.created_at, lang)}`,
            `${mn(f.total)}`,
            's'
          )
        )
        .join('')
    : '';

  const meta = `<table class="s">
    ${row(t('Receipt {{number}}', { number: `<span class="b">${number(sale.number)}</span>` }), dateTime(sale.completed_at, lang))}
    ${row(escapeHtml(register?.name ?? ''), escapeHtml(cashier?.name ?? ''))}
    ${client ? row(t('Client'), escapeHtml(client.name)) : ''}
  </table>`;

  const items = (receipt.items ?? [])
    .map((i) => {
      const name = i.variant_title ? `${i.name} · ${i.variant_title}` : i.name;
      const discount =
        Number(i.line_discount) > 0
          ? `<tr class="s"><td class="in">${t('Discount')}${
              i.discount_type === 'percent' ? ` <bdi>${qty(i.discount_value)}%</bdi>` : ''
            }</td><td class="n">${mn(i.line_discount)}</td></tr>`
          : '';
      return `<tr><td colspan="2">${escapeHtml(name)}</td></tr>
        <tr class="s"><td class="in"><bdi>${qty(i.quantity)} × ${m(i.unit_price)}</bdi></td><td class="n">${m(
          Number(i.quantity) * Number(i.unit_price)
        )}</td></tr>${discount}`;
    })
    .join('');

  const totals = [
    Number(sale.discount_total) > 0 ? row(t('Subtotal'), m(sale.subtotal)) : '',
    Number(sale.cart_discount_amount) > 0
      ? row(
          `${t('Discount')}${sale.discount_reason ? ` (${escapeHtml(sale.discount_reason)})` : ''}`,
          `${mn(sale.cart_discount_amount)}`
        )
      : '',
    sale.tax_enabled && Number(sale.tax_total) > 0
      ? row(sale.prices_include_tax ? t('Tax included') : t('Tax'), m(sale.tax_total))
      : '',
    row(t('TOTAL'), m(sale.total), 'big'),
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
      return row(
        `<span class="in">${t('in {{currency}}', { currency: escapeHtml(code) })}</span>`,
        m(amount, code)
      );
    })
    .join('');

  const payments = (receipt.payments ?? [])
    .map((p) =>
      row(`${methodLabel(p.method, t)} ${escapeHtml(p.currency)}`, m(p.amount, p.currency))
    )
    .join('');
  const change = (receipt.change ?? [])
    .map((c) =>
      row(
        t('Change {{currency}}', { currency: escapeHtml(c.currency) }),
        m(c.amount, c.currency),
        'b'
      )
    )
    .join('');

  const rates = Object.entries(sale.rates ?? {})
    .filter(([code]) => code !== base)
    .map(([code, rate]) => `<bdi>1 ${escapeHtml(base)} = ${m(rate, code)}</bdi>`)
    .join(' · ');

  const body = `${header}<hr>${banner}${meta}<hr>
    <table>${items}</table><hr>
    <table>${totals}${others}</table><hr>
    <table>${payments}${change}</table>
    ${refunds ? `<hr><table>${refunds}${row(t('Refunded'), `${mn(sale.refunded_total)}`, 'b')}</table>` : ''}
    ${rates ? `<div class="c s" style="margin-top:2mm">${t('Rate: {{rates}}', { rates })}</div>` : ''}
    ${sale.note ? `<div class="s" style="margin-top:2mm">${nl2br(sale.note)}</div>` : ''}
    ${location.receipt_footer ? `<hr><div class="c s">${nl2br(location.receipt_footer)}</div>` : ''}
    <div class="c s" style="margin-top:3mm">${t('Thank you!')}</div>`;

  return page(body, { width, lang, title: t('Receipt {{number}}', { number: sale.number }) });
}

/**
 * A refund slip: receipt = what public.sale_receipt() returns, refundId = one of its refunds.
 * options: { logoUrl, width: 80 | 58, t, lang }
 */
export function buildRefundReceiptHtml(
  receipt,
  refundId,
  { logoUrl = null, width = 80, t = plainT, lang = 'en' } = {}
) {
  const { sale, location = {}, client } = receipt;
  const refund = (receipt.refunds ?? []).find((f) => f.id === refundId);
  if (!refund) throw new Error('That refund is not on this sale.');
  const currencies = receipt.currencies ?? [];
  const base = sale.currency;
  const m = (amount, code = base) => money(amount, code, currencies);
  const mn = (amount, code = base) => money(amount, code, currencies, '-');

  const meta = `<table class="s">
    ${row(t('Refund {{number}}', { number: `<span class="b"><bdi>${escapeHtml(refund.number)}</bdi></span>` }), dateTime(refund.created_at, lang))}
    ${row(t('Sale'), `<bdi>${escapeHtml(sale.number)}</bdi>`)}
    ${refund.staff_name ? row(t('By'), escapeHtml(refund.staff_name)) : ''}
    ${client ? row(t('Client'), escapeHtml(client.name)) : ''}
  </table>`;

  const items = (refund.items ?? [])
    .map((i) => {
      const name = i.variant_title ? `${i.name} · ${i.variant_title}` : i.name;
      return `<tr><td colspan="2">${escapeHtml(name)}</td></tr>
        <tr class="s"><td class="in">${t('{{quantity}} returned', { quantity: `<bdi>${qty(i.quantity)}</bdi>` })}</td><td class="n">${mn(i.amount)}</td></tr>`;
    })
    .join('');

  const paid = (refund.payments ?? [])
    .map((p) =>
      row(
        t('{{method}} {{currency}} back', {
          method: methodLabel(p.method, t),
          currency: escapeHtml(p.currency),
        }),
        m(p.amount, p.currency),
        'b'
      )
    )
    .join('');

  const body = `${receiptHeader(receipt, logoUrl, t)}<hr>
    <div class="c big">${t('REFUND')}</div>${meta}<hr>
    <table>${items}</table><hr>
    <table>${row(t('TOTAL REFUNDED'), `${mn(refund.total)}`, 'big')}</table><hr>
    <table>${paid || row(t('Nothing given back'), '')}</table>
    ${refund.reason ? `<div class="s" style="margin-top:2mm">${t('Reason: {{reason}}', { reason: escapeHtml(refund.reason) })}</div>` : ''}
    ${location.receipt_footer ? `<hr><div class="c s">${nl2br(location.receipt_footer)}</div>` : ''}`;

  return page(body, { width, lang, title: t('Refund {{number}}', { number: refund.number }) });
}

/**
 * report: what register_session_report() / close_register_session() return.
 * options: { currencies, width, t, lang } (staff read it: the language of the person printing)
 */
export function buildSessionReportHtml(
  report,
  { currencies = [], width = 80, t = plainT, lang = 'en' } = {}
) {
  const { session, sales, base_currency: base } = report;
  const m = (amount, code = base) => money(amount, code, currencies);
  const mn = (amount, code = base) => money(amount, code, currencies, '-');
  const title = session.status === 'closed' ? t('Z report') : t('X report (till still open)');
  const line = (label) => `<span class="in">${label}</span>`;

  const payments = (report.payments ?? [])
    .map((p) =>
      row(
        `${methodLabel(p.method, t)} ${escapeHtml(p.currency)} (<bdi>${p.count}</bdi>)`,
        m(p.amount, p.currency)
      )
    )
    .join('');

  const cash = (report.cash ?? [])
    .map(
      (c) => `<tr><td colspan="2" class="b">${escapeHtml(c.currency)}</td></tr>
      ${row(line(t('Float')), m(c.opening_float, c.currency))}
      ${row(line(t('Cash sales')), m(c.cash_sales, c.currency))}
      ${Number(c.change_given) ? row(line(t('Change given')), `${mn(c.change_given, c.currency)}`) : ''}
      ${Number(c.cash_refunds) ? row(line(t('Cash refunds')), `${mn(c.cash_refunds, c.currency)}`) : ''}
      ${Number(c.cash_in) ? row(line(t('Cash in')), m(c.cash_in, c.currency)) : ''}
      ${Number(c.cash_out) ? row(line(t('Cash out')), `${mn(c.cash_out, c.currency)}`) : ''}
      ${row(line(t('Expected')), m(c.expected, c.currency), 'b')}
      ${c.counted !== null && c.counted !== undefined ? row(line(t('Counted')), m(c.counted, c.currency)) : ''}
      ${
        c.difference !== null && c.difference !== undefined
          ? row(
              line(
                Number(c.difference) < 0
                  ? t('Short')
                  : Number(c.difference) > 0
                    ? t('Over')
                    : t('Difference')
              ),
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
        `${methodLabel(p.method, t)} ${escapeHtml(p.currency)} (<bdi>${p.count}</bdi>)`,
        `${mn(p.amount, p.currency)}`
      )
    )
    .join('');
  const refunds = report.refunds ?? { count: 0, total: 0 };
  const voids = report.voids ?? { count: 0, total: 0 };

  // cash paid out for an expense (or put back when it was voided) names the expense
  const moveLabel = (mv) => {
    if (!mv.expense_number) return escapeHtml(mv.reason);
    const number = `<bdi>${escapeHtml(mv.expense_number)}</bdi>`;
    const label =
      Number(mv.amount) < 0
        ? t('Expense {{number}}', { number })
        : t('Expense {{number}} voided', { number });
    return `${label}${mv.note ? ` · ${escapeHtml(mv.note)}` : ''}`;
  };
  const moves = (report.cash_moves ?? [])
    .map((mv) =>
      row(
        `${moveLabel(mv)}${mv.staff_name ? ` · ${escapeHtml(mv.staff_name)}` : ''}`,
        m(mv.amount, mv.currency)
      )
    )
    .join('');
  const expenses = (report.expenses ?? [])
    .filter((x) => Number(x.amount) || Number(x.count))
    .map((x) =>
      row(
        t('Expenses paid ({{n}}) {{currency}}', { n: x.count, currency: escapeHtml(x.currency) }),
        mn(x.amount, x.currency)
      )
    )
    .join('');

  const body = `<div class="c big">${escapeHtml(title)}</div>
    <div class="c">${escapeHtml(session.location_name)} · ${escapeHtml(session.register_name)}</div>
    <div class="c s"><bdi>${escapeHtml(session.number)}</bdi></div><hr>
    <table class="s">
      ${row(t('Opened'), `${dateTime(session.opened_at, lang)}${session.opened_by_name ? ` · ${escapeHtml(session.opened_by_name)}` : ''}`)}
      ${session.closed_at ? row(t('Closed'), `${dateTime(session.closed_at, lang)}${session.closed_by_name ? ` · ${escapeHtml(session.closed_by_name)}` : ''}`) : ''}
    </table><hr>
    <table>
      ${row(t('Sales'), escapeHtml(String(sales.count)))}
      ${row(t('Items'), qty(sales.items))}
      ${Number(sales.discounts) ? row(t('Discounts'), `${mn(sales.discounts)}`) : ''}
      ${Number(sales.tax) ? row(t('Tax'), m(sales.tax)) : ''}
      ${row(t('Total sales'), m(sales.total), 'b')}
      ${Number(sales.rounding) ? row(t('Cash rounding'), m(sales.rounding)) : ''}
      ${Number(refunds.count) ? row(t('Refunds ({{n}})', { n: refunds.count }), `${mn(refunds.total)}`) : ''}
      ${Number(refunds.count) ? row(t('Net sales'), m(Number(sales.total) - Number(refunds.total)), 'b') : ''}
      ${Number(voids.count) ? row(t('Voided sales ({{n}})', { n: voids.count }), m(voids.total), 's') : ''}
    </table><hr>
    <div class="b">${t('Payments')}</div><table>${payments || row(t('None'), '')}</table><hr>
    ${refundPayments ? `<div class="b">${t('Refunds paid out')}</div><table>${refundPayments}</table><hr>` : ''}
    <div class="b">${t('Cash drawer')}</div><table>${cash}</table>
    ${moves ? `<hr><div class="b">${t('Cash in / out')}</div><table class="s">${moves}</table>` : ''}
    ${expenses ? `<table class="s">${expenses}</table>` : ''}
    ${session.closing_note ? `<hr><div class="s">${nl2br(session.closing_note)}</div>` : ''}`;

  return page(body, { width, lang, title: `${title} ${session.number}` });
}

/**
 * A test page for the hardware settings: checks the paper width (the framed box must print
 * with both side borders), Arabic text, a logo when there is one, and the cut.
 * info: { businessName, deviceName, printer, mode, width, logoUrl, printedAt, t, lang }
 */
export function buildTestReceiptHtml({
  businessName = '',
  deviceName = '',
  printer = '',
  mode = '',
  width = 80,
  logoUrl = null,
  printedAt = new Date(),
  t = plainT,
  lang = 'en',
} = {}) {
  const body = [
    logoUrl ? `<img class="logo" src="${escapeHtml(logoUrl)}" alt="">` : '',
    `<div class="c big">${t('Printer test')}</div>`,
    businessName ? `<div class="c">${escapeHtml(businessName)}</div>` : '',
    `<div class="c s">${dateTime(printedAt, lang)}</div>`,
    '<hr>',
    '<table>',
    deviceName ? row(t('Till'), escapeHtml(deviceName)) : '',
    row(t('Printer'), escapeHtml(printer || t('System default'))),
    mode ? row(t('Mode'), escapeHtml(mode)) : '',
    row(t('Paper'), `<bdi>${width} mm</bdi>`),
    '</table>',
    '<hr>',
    // both side borders must print: then nothing is cut off at the edges
    `<div class="c b" dir="ltr" style="border: 2px solid #000; padding: 1mm 0">|&lt; ${width === 58 ? 48 : 72} mm &gt;|</div>`,
    '<table>',
    row('Shampoo 250ml', '$10.00'),
    row('Hair cut', 'LBP 1,790,000'),
    row(`<span class="b">${t('Total')}</span>`, '<span class="b"><bdi>$30.00</bdi></span>', 'b'),
    '</table>',
    '<hr>',
    '<div class="c" dir="rtl" lang="ar">شكراً لزيارتكم — اختبار الطابعة</div>',
    '<div class="c s">Merci de votre visite</div>',
    '<hr>',
    `<div class="c s">${t('If this is readable and nothing is cut off, printing works.')}</div>`,
  ].join('');

  return page(body, { width, lang, title: t('Printer test') });
}
