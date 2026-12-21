import { it, expect, describe } from 'vitest';

import {
  escapeHtml,
  buildReceiptHtml,
  buildTestReceiptHtml,
  buildSessionReportHtml,
} from './receipt-html';

const CURRENCIES = [
  { code: 'USD', symbol: '$', decimals: 2, cash_rounding: 0.01, is_base: true },
  { code: 'LBP', symbol: 'LBP', decimals: 0, cash_rounding: 5000, is_base: false },
];

const RECEIPT = {
  sale: {
    number: 'HAMR-000012',
    completed_at: '2026-12-21T10:30:00Z',
    currency: 'USD',
    rates: { USD: 1, LBP: 89500 },
    subtotal: 23.5,
    discount_total: 0,
    cart_discount_amount: 0,
    tax_enabled: false,
    tax_total: 0,
    total: 23.5,
  },
  business: { name: 'Salon <Rita>', tax_number: '123' },
  location: { name: 'Hamra', receipt_footer: 'No refunds\nafter 7 days' },
  register: { name: 'Counter' },
  cashier: { name: 'Mona' },
  client: { name: 'Karim' },
  items: [
    { name: 'Shampoo', variant_title: '250ml', quantity: 1, unit_price: 10, line_discount: 0 },
    {
      name: 'Comb',
      variant_title: '',
      quantity: 1,
      unit_price: 13.5,
      line_discount: 1.35,
      discount_type: 'percent',
      discount_value: 10,
    },
  ],
  payments: [
    { method: 'cash', currency: 'USD', amount: 20 },
    { method: 'cash', currency: 'LBP', amount: 400000 },
  ],
  change: [{ currency: 'LBP', amount: 85000 }],
  currencies: CURRENCIES,
};

describe('buildReceiptHtml', () => {
  const html = buildReceiptHtml(RECEIPT);

  it('escapes what people typed', () => {
    expect(html).toContain('Salon &lt;Rita&gt;');
    expect(html).not.toContain('<Rita>');
  });

  it('shows the total in every currency at the sale rate, cash-rounded', () => {
    expect(html).toContain('$23.50');
    expect(html).toMatch(/2,105,000/);
    expect(html).not.toMatch(/2,103,250/);
  });

  it('lists tenders, change and the rate', () => {
    expect(html).toMatch(/400,000/);
    expect(html).toMatch(/Change LBP/);
    expect(html).toMatch(/89,500/);
  });

  it('shows line discounts, the client and the footer', () => {
    expect(html).toContain('Discount 10%');
    expect(html).toContain('Karim');
    expect(html).toContain('No refunds<br>after 7 days');
  });

  it('fits 58 mm paper when asked', () => {
    expect(buildReceiptHtml(RECEIPT, { width: 58 })).toContain('size: 58mm');
  });
});

describe('buildSessionReportHtml', () => {
  it('shows over/short per currency', () => {
    const html = buildSessionReportHtml(
      {
        base_currency: 'USD',
        session: {
          number: 'Z-HAMR-000003',
          status: 'closed',
          location_name: 'Hamra',
          register_name: 'Counter',
          opened_at: '2026-12-21T08:00:00Z',
          closed_at: '2026-12-21T20:00:00Z',
        },
        sales: { count: 12, items: 20, discounts: 0, tax: 0, total: 400, rounding: 0.02 },
        payments: [{ method: 'cash', currency: 'USD', amount: 300, count: 9 }],
        cash: [
          {
            currency: 'USD',
            opening_float: 50,
            cash_sales: 300,
            change_given: 10,
            cash_in: 0,
            cash_out: 0,
            expected: 340,
            counted: 338,
            difference: -2,
          },
        ],
        cash_moves: [],
      },
      { currencies: CURRENCIES }
    );
    expect(html).toContain('Z report');
    expect(html).toContain('Short');
    expect(html).toContain('-$2.00');
  });

  it('marks an open till as an X report', () => {
    const html = buildSessionReportHtml(
      {
        base_currency: 'USD',
        session: { number: 'Z-1', status: 'open', location_name: 'A', register_name: 'B' },
        sales: { count: 0, items: 0, total: 0 },
        payments: [],
        cash: [],
      },
      { currencies: CURRENCIES }
    );
    expect(html).toContain('X report');
  });
});

describe('escapeHtml', () => {
  it('escapes quotes too', () => {
    expect(escapeHtml(`"a" 'b'`)).toBe('&quot;a&quot; &#39;b&#39;');
  });
});

describe('buildTestReceiptHtml', () => {
  it('describes the setup, escaped, at the paper width', () => {
    const html = buildTestReceiptHtml({
      businessName: 'Salon <Rita>',
      deviceName: 'Counter',
      printer: 'POS-80',
      mode: 'ESC/POS',
      width: 58,
      printedAt: '2026-12-21T10:30:00Z',
    });
    expect(html).toContain('Salon &lt;Rita&gt;');
    expect(html).toContain('POS-80');
    expect(html).toContain('size: 58mm auto');
    expect(html).toContain('|&lt; 48 mm &gt;|');
    expect(html).toContain('dir="rtl"');
  });

  it('falls back to the system default printer and 80 mm', () => {
    const html = buildTestReceiptHtml();
    expect(html).toContain('System default');
    expect(html).toContain('size: 80mm auto');
    expect(html).not.toContain('<img');
  });
});
