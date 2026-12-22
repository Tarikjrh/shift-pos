import { it, expect, describe } from 'vitest';

import {
  escapeHtml,
  receiptLanguage,
  buildReceiptHtml,
  buildTestReceiptHtml,
  buildRefundReceiptHtml,
  buildSessionReportHtml,
} from './receipt-html';

// the HTML without the <bdi> that keeps amounts in order in Arabic
const plain = (html) => html.replace(/<\/?bdi>/g, '');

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
    expect(plain(html)).toContain('Salon &lt;Rita&gt;');
    expect(plain(html)).not.toContain('<Rita>');
  });

  it('shows the total in every currency at the sale rate, cash-rounded', () => {
    expect(plain(html)).toContain('$23.50');
    expect(plain(html)).toMatch(/2,105,000/);
    expect(plain(html)).not.toMatch(/2,103,250/);
  });

  it('lists tenders, change and the rate', () => {
    expect(plain(html)).toMatch(/400,000/);
    expect(plain(html)).toMatch(/Change LBP/);
    expect(plain(html)).toMatch(/89,500/);
  });

  it('shows line discounts, the client and the footer', () => {
    expect(plain(html)).toContain('Discount 10%');
    expect(plain(html)).toContain('Karim');
    expect(plain(html)).toContain('No refunds<br>after 7 days');
  });

  it('fits 58 mm paper when asked', () => {
    expect(buildReceiptHtml(RECEIPT, { width: 58 })).toContain('size: 58mm');
  });

  it('marks a reprint as a copy, with its refunds', () => {
    expect(plain(html)).not.toContain('COPY');
    const copy = buildReceiptHtml(
      { ...RECEIPT, sale: { ...RECEIPT.sale, refunded_total: 10 }, refunds: [REFUND] },
      { copy: true }
    );
    expect(plain(copy)).toContain('COPY');
    expect(plain(copy)).toContain('Refund RF-HAMR-000001');
    expect(plain(copy)).toContain('-$10.00');
  });

  it('says when a sale was voided', () => {
    const voided = buildReceiptHtml(
      { ...RECEIPT, sale: { ...RECEIPT.sale, status: 'voided', void_reason: 'Wrong <item>' } },
      { copy: true }
    );
    expect(plain(voided)).toContain('VOIDED');
    expect(plain(voided)).toContain('Wrong &lt;item&gt;');
  });
});

const REFUND = {
  id: 'r1',
  number: 'RF-HAMR-000001',
  created_at: '2026-12-21T11:00:00Z',
  total: 10,
  reason: 'Allergic',
  staff_name: 'Rita',
  items: [{ name: 'Shampoo', variant_title: '250ml', quantity: 1, amount: 10 }],
  payments: [{ method: 'cash', currency: 'LBP', amount: 895000 }],
};

describe('buildRefundReceiptHtml', () => {
  const html = buildRefundReceiptHtml({ ...RECEIPT, refunds: [REFUND] }, 'r1');

  it('shows what came back and what was given back', () => {
    expect(plain(html)).toContain('REFUND');
    expect(plain(html)).toContain('RF-HAMR-000001');
    expect(plain(html)).toContain('HAMR-000012');
    expect(plain(html)).toContain('Shampoo · 250ml');
    expect(plain(html)).toContain('-$10.00');
    expect(plain(html)).toMatch(/Cash LBP back/);
    expect(plain(html)).toMatch(/895,000/);
    expect(plain(html)).toContain('Allergic');
  });

  it("refuses a refund that isn't on the sale", () => {
    expect(() => buildRefundReceiptHtml(RECEIPT, 'nope')).toThrow();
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
    expect(plain(html)).toContain('Z report');
    expect(plain(html)).toContain('Short');
    expect(plain(html)).toContain('-$2.00');
    expect(plain(html)).not.toContain('Refunds');
  });

  it('lists refunds, cash refunds and voids', () => {
    const html = buildSessionReportHtml(
      {
        base_currency: 'USD',
        session: { number: 'Z-2', status: 'closed', location_name: 'A', register_name: 'B' },
        sales: { count: 3, items: 5, total: 100 },
        refunds: { count: 2, total: 30 },
        voids: { count: 1, total: 50 },
        payments: [],
        refund_payments: [{ method: 'card', currency: 'USD', amount: 20, count: 1 }],
        cash: [
          {
            currency: 'USD',
            opening_float: 0,
            cash_sales: 100,
            change_given: 0,
            cash_refunds: 10,
            cash_in: 0,
            cash_out: 0,
            expected: 90,
          },
        ],
      },
      { currencies: CURRENCIES }
    );
    expect(plain(html)).toContain('Refunds (2)');
    expect(plain(html)).toContain('Net sales');
    expect(plain(html)).toContain('$70.00');
    expect(plain(html)).toContain('Voided sales (1)');
    expect(plain(html)).toContain('Refunds paid out');
    expect(plain(html)).toContain('Cash refunds');
  });

  it('names the expenses paid from the drawer', () => {
    const html = buildSessionReportHtml(
      {
        base_currency: 'USD',
        session: { number: 'Z-3', status: 'closed', location_name: 'A', register_name: 'B' },
        sales: { count: 0, items: 0, total: 0 },
        payments: [],
        cash: [
          {
            currency: 'USD',
            opening_float: 100,
            cash_sales: 0,
            change_given: 0,
            cash_in: 30,
            cash_out: 60,
            expected: 70,
          },
        ],
        cash_moves: [
          {
            amount: -30,
            currency: 'USD',
            reason: 'Expense EXP-000007',
            note: 'Cleaning shop',
            expense_number: 'EXP-000007',
          },
          { amount: -30, currency: 'USD', reason: 'Bank deposit', note: null },
          {
            amount: 30,
            currency: 'USD',
            reason: 'Void EXP-000007',
            note: 'wrong',
            expense_number: 'EXP-000007',
          },
        ],
        expenses: [{ currency: 'USD', amount: 0, count: 1 }],
      },
      { currencies: CURRENCIES }
    );
    expect(plain(html)).toContain('Expense EXP-000007 · Cleaning shop');
    expect(plain(html)).toContain('Expense EXP-000007 voided · wrong');
    expect(plain(html)).toContain('Bank deposit');
    expect(plain(html)).toContain('Expenses paid (1) USD');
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
    expect(plain(html)).toContain('X report');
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
    expect(plain(html)).toContain('Salon &lt;Rita&gt;');
    expect(plain(html)).toContain('POS-80');
    expect(plain(html)).toContain('size: 58mm auto');
    expect(plain(html)).toContain('|&lt; 48 mm &gt;|');
    expect(plain(html)).toContain('dir="rtl"');
  });

  it('falls back to the system default printer and 80 mm', () => {
    const html = buildTestReceiptHtml();
    expect(plain(html)).toContain('System default');
    expect(plain(html)).toContain('size: 80mm auto');
    expect(plain(html)).not.toContain('<img');
  });
});

describe('receipt language', () => {
  const t = (key, vars = {}) =>
    ({
      'Receipt {{number}}': 'إيصال {{number}}',
      TOTAL: 'المجموع',
      Client: 'الزبون',
      'Thank you!': 'شكراً!',
    })[key]?.replace('{{number}}', vars.number ?? '') ?? key;

  it('prints in the language it is given, right to left for Arabic', () => {
    const html = buildReceiptHtml(RECEIPT, { t, lang: 'ar' });
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(html).toContain('المجموع');
    expect(html).toContain('شكراً!');
    expect(plain(html)).toContain('$23.50');
    expect(buildReceiptHtml(RECEIPT)).toContain('<html lang="en" dir="ltr">');
  });

  it('is the client’s language, else the business’s receipt language, else English', () => {
    expect(
      receiptLanguage({ client: { language: 'fr' }, business: { receipt_language: 'ar' } })
    ).toBe('fr');
    expect(
      receiptLanguage({ client: { language: null }, business: { receipt_language: 'ar' } })
    ).toBe('ar');
    expect(receiptLanguage({ business: {} })).toBe('en');
    expect(receiptLanguage({ client: { language: 'xx' } })).toBe('en');
  });
});
