// i18n-namespace: reports
import { tKey } from 'src/locales/t-key';

// ----------------------------------------------------------------------
// The report catalogue: what each report (a private.report_<key> function in the
// database) shows. Pure data, unit-tested in report-utils.test.js. Titles, descriptions and
// labels are marked with tKey (English): translate them where they're shown, with t(value).
//
// filters: which filters apply: period, group (day/week/month), location, staff,
//   category, expense_category, currency, days
// columns: { key, label, type, total, cost, purchaseCost, link, sortable, width, flex }
//   type: text | period | datetime | date | money (base) | amount (in row[currencyKey])
//         | qty | count | percent | hours | bool | method | status | expense_category
//   empty: the text for an empty value (e.g. "Whole business")
//   total: add it up in the totals line; cost / purchaseCost: only for people who see costs
// chart: { kind: 'time' | 'top' | 'donut', type: bar | area | line, series: [{ key, label }],
//          stacked, horizontal }
// ----------------------------------------------------------------------

export const REPORT_GROUPS = [
  { key: 'sales', title: tKey('Sales'), icon: 'solar:cart-3-bold' },
  { key: 'currency', title: tKey('Currency'), icon: 'solar:dollar-bold-duotone' },
  { key: 'profit', title: tKey('Profit'), icon: 'eva:trending-up-fill' },
  { key: 'inventory', title: tKey('Inventory'), icon: 'solar:box-minimalistic-bold' },
  { key: 'purchasing', title: tKey('Purchasing'), icon: 'solar:bill-list-bold-duotone' },
  { key: 'clients', title: tKey('Clients'), icon: 'solar:users-group-rounded-bold-duotone' },
  { key: 'staff', title: tKey('Staff'), icon: 'solar:user-id-bold' },
  { key: 'cash', title: tKey('Cash'), icon: 'solar:wad-of-money-bold' },
  { key: 'tax', title: tKey('Tax'), icon: 'solar:file-text-bold' },
  { key: 'expenses', title: tKey('Expenses & profit'), icon: 'solar:bill-list-bold' },
];

const SALES_FILTERS = ['period', 'location', 'staff', 'category'];

// the money columns every "sales by …" report shares
const salesColumns = ({ count = true } = {}) => [
  ...(count ? [{ key: 'sales', label: tKey('Sales'), type: 'count', total: true }] : []),
  { key: 'items', label: tKey('Items'), type: 'qty', total: true },
  { key: 'gross', label: tKey('Before discounts'), type: 'money', total: true },
  { key: 'discounts', label: tKey('Discounts'), type: 'money', total: true },
  { key: 'tax', label: tKey('Tax'), type: 'money', total: true },
  { key: 'total', label: tKey('Sold'), type: 'money', total: true },
  { key: 'refunded', label: tKey('Refunded'), type: 'money', total: true },
  { key: 'net', label: tKey('Net sales'), type: 'money', total: true },
  ...(count
    ? [{ key: 'avg_ticket', label: tKey('Average sale'), type: 'money', ratio: ['net', 'sales'] }]
    : []),
];

const NET_TOP = {
  kind: 'top',
  type: 'bar',
  horizontal: true,
  series: [{ key: 'net', label: tKey('Net sales') }],
};

export const REPORTS = [
  // Sales -----------------------------------------------------------------
  {
    key: 'sales_by_period',
    group: 'sales',
    title: tKey('Sales by day, week or month'),
    description: tKey('Net sales over time. Refunds count against the day of the sale.'),
    filters: [...SALES_FILTERS, 'group'],
    columns: [
      { key: 'label', label: tKey('Period'), type: 'period', sortField: 'key' },
      ...salesColumns(),
    ],
    chart: { kind: 'time', type: 'bar', series: [{ key: 'net', label: tKey('Net sales') }] },
  },
  {
    key: 'sales_by_hour',
    group: 'sales',
    title: tKey('Sales by hour of day'),
    description: tKey('When the shop is busy (business time zone).'),
    filters: SALES_FILTERS,
    columns: [
      { key: 'label', label: tKey('Hour'), type: 'text', sortField: 'key' },
      ...salesColumns(),
    ],
    chart: { kind: 'time', type: 'bar', series: [{ key: 'net', label: tKey('Net sales') }] },
  },
  {
    key: 'sales_by_location',
    group: 'sales',
    title: tKey('Sales by location'),
    filters: SALES_FILTERS,
    columns: [{ key: 'label', label: tKey('Location'), type: 'text' }, ...salesColumns()],
    chart: { kind: 'donut', series: [{ key: 'net', label: tKey('Net sales') }] },
  },
  {
    key: 'sales_by_register',
    group: 'sales',
    title: tKey('Sales by till'),
    filters: SALES_FILTERS,
    columns: [
      { key: 'label', label: tKey('Till'), type: 'text' },
      { key: 'sub', label: tKey('Location'), type: 'text' },
      ...salesColumns(),
    ],
    chart: NET_TOP,
  },
  {
    key: 'sales_by_product',
    group: 'sales',
    title: tKey('Sales by product'),
    description: tKey('Products and services sold, best first.'),
    filters: SALES_FILTERS,
    columns: [
      { key: 'label', label: tKey('Product'), type: 'text', flex: 1.4 },
      { key: 'sub', label: tKey('Category'), type: 'text' },
      { key: 'refunded_items', label: tKey('Items back'), type: 'qty', total: true },
      ...salesColumns({ count: false }),
    ],
    chart: NET_TOP,
  },
  {
    key: 'sales_by_variant',
    group: 'sales',
    title: tKey('Sales by variant'),
    description: tKey('Each size / color / option on its own.'),
    filters: SALES_FILTERS,
    columns: [
      { key: 'label', label: tKey('Item'), type: 'text', flex: 1.4 },
      { key: 'sub', label: tKey('SKU'), type: 'text' },
      { key: 'refunded_items', label: tKey('Items back'), type: 'qty', total: true },
      ...salesColumns({ count: false }),
    ],
    chart: NET_TOP,
  },
  {
    key: 'sales_by_category',
    group: 'sales',
    title: tKey('Sales by category'),
    filters: SALES_FILTERS,
    columns: [
      { key: 'label', label: tKey('Category'), type: 'text', flex: 1.4 },
      ...salesColumns({ count: false }),
    ],
    chart: { kind: 'donut', series: [{ key: 'net', label: tKey('Net sales') }] },
  },
  {
    key: 'sales_by_payment_method',
    group: 'sales',
    title: tKey('Sales by payment method'),
    description: tKey('Money in by method, in the base currency. Staff = the cashier.'),
    filters: ['period', 'location', 'staff', 'currency'],
    columns: [
      { key: 'label', label: tKey('Method'), type: 'method' },
      { key: 'payments', label: tKey('Payments'), type: 'count', total: true },
      { key: 'received', label: tKey('Received'), type: 'money', total: true },
      { key: 'change', label: tKey('Change given'), type: 'money', total: true },
      { key: 'refunded', label: tKey('Refunded'), type: 'money', total: true },
      { key: 'net', label: tKey('Net'), type: 'money', total: true },
    ],
    chart: { kind: 'donut', series: [{ key: 'net', label: tKey('Net') }] },
  },
  {
    key: 'discounts',
    group: 'sales',
    title: tKey('Discounts given'),
    description: tKey('Sales with a line or cart discount. Staff = the cashier.'),
    filters: ['period', 'location', 'staff'],
    columns: [
      { key: 'completed_at', label: tKey('When'), type: 'datetime' },
      { key: 'number', label: tKey('Sale'), type: 'text', link: 'sale' },
      { key: 'location', label: tKey('Location'), type: 'text' },
      { key: 'cashier', label: tKey('Cashier'), type: 'text' },
      { key: 'client', label: tKey('Client'), type: 'text' },
      { key: 'subtotal', label: tKey('Before discounts'), type: 'money', total: true },
      { key: 'line_discounts', label: tKey('Line discounts'), type: 'money', total: true },
      { key: 'cart_discount', label: tKey('Cart discount'), type: 'money', total: true },
      { key: 'discounts', label: tKey('Discount'), type: 'money', total: true },
      { key: 'total', label: tKey('Total'), type: 'money', total: true },
      { key: 'reason', label: tKey('Reason'), type: 'text' },
      { key: 'approved_by', label: tKey('Approved by'), type: 'text' },
    ],
  },
  {
    key: 'voids',
    group: 'sales',
    title: tKey('Voids'),
    description: tKey('Voided sales (by the day they were voided).'),
    filters: ['period', 'location', 'staff'],
    columns: [
      { key: 'voided_at', label: tKey('Voided'), type: 'datetime' },
      { key: 'number', label: tKey('Sale'), type: 'text', link: 'sale' },
      { key: 'location', label: tKey('Location'), type: 'text' },
      { key: 'cashier', label: tKey('Cashier'), type: 'text' },
      { key: 'voided_by', label: tKey('Voided by'), type: 'text' },
      { key: 'approved_by', label: tKey('Approved by'), type: 'text' },
      { key: 'reason', label: tKey('Reason'), type: 'text', flex: 1.2 },
      { key: 'items', label: tKey('Items'), type: 'qty', total: true },
      { key: 'total', label: tKey('Total'), type: 'money', total: true },
    ],
  },
  {
    key: 'refunds',
    group: 'sales',
    title: tKey('Refunds'),
    description: tKey(
      'Refunds by the day they were made. Rounding = cash steps on the money handed back.'
    ),
    filters: ['period', 'location', 'staff'],
    columns: [
      { key: 'created_at', label: tKey('When'), type: 'datetime' },
      { key: 'number', label: tKey('Refund'), type: 'text', link: 'refund' },
      { key: 'sale_number', label: tKey('Sale'), type: 'text', link: 'refund' },
      { key: 'location', label: tKey('Location'), type: 'text' },
      { key: 'staff', label: tKey('By'), type: 'text' },
      { key: 'reason', label: tKey('Reason'), type: 'text', flex: 1.2 },
      { key: 'methods', label: tKey('Paid by'), type: 'text' },
      { key: 'items', label: tKey('Items'), type: 'qty', total: true },
      { key: 'restocked', label: tKey('Restocked'), type: 'qty', total: true },
      { key: 'total', label: tKey('Refunded'), type: 'money', total: true },
      { key: 'tax', label: tKey('Tax'), type: 'money', total: true },
      { key: 'paid_out', label: tKey('Paid out'), type: 'money', total: true },
      { key: 'rounding', label: tKey('Rounding'), type: 'money', total: true },
    ],
  },

  // Currency --------------------------------------------------------------
  {
    key: 'tenders',
    group: 'currency',
    title: tKey('Payments and change per currency'),
    description: tKey(
      'Each currency in its own amounts (never added across currencies), with its base value at the rates used.'
    ),
    filters: ['period', 'location', 'staff', 'currency'],
    columns: [
      { key: 'currency', label: tKey('Currency'), type: 'text' },
      { key: 'method', label: tKey('Method'), type: 'method' },
      { key: 'payments', label: tKey('Payments'), type: 'count' },
      { key: 'received', label: tKey('Received'), type: 'amount', currencyKey: 'currency' },
      { key: 'change', label: tKey('Change given'), type: 'amount', currencyKey: 'currency' },
      { key: 'refunded', label: tKey('Refunded'), type: 'amount', currencyKey: 'currency' },
      { key: 'net', label: tKey('Net'), type: 'amount', currencyKey: 'currency' },
      { key: 'net_base', label: tKey('Net (base)'), type: 'money', total: true },
    ],
  },
  {
    key: 'rate_history',
    group: 'currency',
    title: tKey('Exchange rate history'),
    description: tKey('Every rate set in the period, with who set it.'),
    filters: ['period', 'currency'],
    columns: [
      { key: 'effective_from', label: tKey('From'), type: 'datetime' },
      { key: 'currency', label: tKey('Currency'), type: 'text' },
      { key: 'rate', label: tKey('Rate (per 1 base)'), type: 'qty' },
      { key: 'previous_rate', label: tKey('Before'), type: 'qty' },
      { key: 'change_pct', label: tKey('Change'), type: 'percent' },
      { key: 'set_by', label: tKey('Set by'), type: 'text' },
      { key: 'note', label: tKey('Note'), type: 'text', flex: 1.2 },
    ],
    chart: { kind: 'rate', type: 'line', series: [{ key: 'rate', label: tKey('Rate') }] },
  },
  {
    key: 'rounding',
    group: 'currency',
    title: tKey('Cash rounding'),
    description: tKey(
      'What cash steps (e.g. LBP 5,000) left over on sales (+) and handed back on refunds. Net = kept by the business.'
    ),
    filters: ['period', 'location', 'staff', 'group'],
    columns: [
      { key: 'period', label: tKey('Period'), type: 'period' },
      { key: 'rounded_sales', label: tKey('Rounded sales'), type: 'count', total: true },
      { key: 'sales_rounding', label: tKey('On sales'), type: 'money', total: true },
      { key: 'refunds_rounding', label: tKey('On refunds'), type: 'money', total: true },
      { key: 'net', label: tKey('Net'), type: 'money', total: true },
    ],
    chart: {
      kind: 'time',
      type: 'bar',
      x: 'period',
      series: [{ key: 'net', label: tKey('Net rounding') }],
    },
  },

  // Profit ----------------------------------------------------------------
  {
    key: 'profit_by_period',
    group: 'profit',
    title: tKey('Profit over time'),
    description: tKey(
      'Revenue before tax, after refunds; cost of what was sold (refunds put back in stock take their cost back).'
    ),
    filters: [...SALES_FILTERS, 'group'],
    columns: [
      { key: 'label', label: tKey('Period'), type: 'period', sortField: 'key' },
      { key: 'quantity', label: tKey('Items'), type: 'qty', total: true },
      { key: 'revenue', label: tKey('Revenue'), type: 'money', total: true },
      { key: 'cost', label: tKey('Cost'), type: 'money', total: true },
      { key: 'margin', label: tKey('Margin'), type: 'money', total: true },
      {
        key: 'margin_pct',
        label: tKey('Margin %'),
        type: 'percent',
        ratio: ['margin', 'revenue', 100],
      },
    ],
    chart: {
      kind: 'time',
      type: 'bar',
      series: [
        { key: 'revenue', label: tKey('Revenue') },
        { key: 'margin', label: tKey('Margin') },
      ],
    },
  },
  {
    key: 'profit_by_product',
    group: 'profit',
    title: tKey('Profit by product'),
    filters: SALES_FILTERS,
    columns: [
      { key: 'label', label: tKey('Product'), type: 'text', flex: 1.4 },
      { key: 'sub', label: tKey('Category'), type: 'text' },
      { key: 'quantity', label: tKey('Items'), type: 'qty', total: true },
      { key: 'revenue', label: tKey('Revenue'), type: 'money', total: true },
      { key: 'cost', label: tKey('Cost'), type: 'money', total: true },
      { key: 'margin', label: tKey('Margin'), type: 'money', total: true },
      {
        key: 'margin_pct',
        label: tKey('Margin %'),
        type: 'percent',
        ratio: ['margin', 'revenue', 100],
      },
    ],
    chart: {
      kind: 'top',
      type: 'bar',
      horizontal: true,
      series: [{ key: 'margin', label: tKey('Margin') }],
    },
  },
  {
    key: 'profit_by_category',
    group: 'profit',
    title: tKey('Profit by category'),
    filters: SALES_FILTERS,
    columns: [
      { key: 'label', label: tKey('Category'), type: 'text', flex: 1.4 },
      { key: 'quantity', label: tKey('Items'), type: 'qty', total: true },
      { key: 'revenue', label: tKey('Revenue'), type: 'money', total: true },
      { key: 'cost', label: tKey('Cost'), type: 'money', total: true },
      { key: 'margin', label: tKey('Margin'), type: 'money', total: true },
      {
        key: 'margin_pct',
        label: tKey('Margin %'),
        type: 'percent',
        ratio: ['margin', 'revenue', 100],
      },
    ],
    chart: {
      kind: 'top',
      type: 'bar',
      horizontal: true,
      series: [{ key: 'margin', label: tKey('Margin') }],
    },
  },

  // Inventory -------------------------------------------------------------
  {
    key: 'stock_value',
    group: 'inventory',
    title: tKey('Stock value'),
    description: tKey('What is on the shelves now, at the average cost. Dates don’t apply.'),
    filters: ['location', 'category'],
    columns: [
      { key: 'location', label: tKey('Location'), type: 'text' },
      { key: 'category', label: tKey('Category'), type: 'text', flex: 1.4 },
      { key: 'items', label: tKey('Items in stock'), type: 'count', total: true },
      { key: 'units', label: tKey('Units'), type: 'qty', total: true },
      { key: 'negative_items', label: tKey('Below zero'), type: 'count', total: true },
      { key: 'value', label: tKey('Value'), type: 'money', total: true, cost: true },
    ],
    chart: { kind: 'donut', x: 'category', series: [{ key: 'value', label: tKey('Value') }] },
  },
  {
    key: 'low_stock',
    group: 'inventory',
    title: tKey('Low stock'),
    description: tKey('At or under the reorder point, or below zero. Dates don’t apply.'),
    filters: ['location', 'category'],
    columns: [
      { key: 'label', label: tKey('Item'), type: 'text', flex: 1.4 },
      { key: 'sku', label: tKey('SKU'), type: 'text' },
      { key: 'category', label: tKey('Category'), type: 'text' },
      { key: 'location', label: tKey('Location'), type: 'text' },
      { key: 'on_hand', label: tKey('On hand'), type: 'qty' },
      { key: 'reorder_point', label: tKey('Reorder at'), type: 'qty' },
      { key: 'reorder_qty', label: tKey('Reorder qty'), type: 'qty' },
      { key: 'status', label: tKey('Status'), type: 'status' },
      { key: 'last_movement_at', label: tKey('Last movement'), type: 'datetime' },
    ],
  },
  {
    key: 'dead_stock',
    group: 'inventory',
    title: tKey('Dead stock'),
    description: tKey('In stock for longer than the chosen days without a sale.'),
    filters: ['location', 'category', 'days'],
    columns: [
      { key: 'label', label: tKey('Item'), type: 'text', flex: 1.4 },
      { key: 'sku', label: tKey('SKU'), type: 'text' },
      { key: 'category', label: tKey('Category'), type: 'text' },
      { key: 'location', label: tKey('Location'), type: 'text' },
      { key: 'on_hand', label: tKey('On hand'), type: 'qty', total: true },
      { key: 'value', label: tKey('Value'), type: 'money', total: true, cost: true },
      { key: 'last_sold_at', label: tKey('Last sold'), type: 'datetime' },
      { key: 'days_since_sale', label: tKey('Days since'), type: 'count' },
      { key: 'in_stock_since', label: tKey('In stock since'), type: 'datetime' },
    ],
  },
  {
    key: 'transfer_variance',
    group: 'inventory',
    title: tKey('Transfer differences'),
    description: tKey('Transfers received in the period whose lines didn’t arrive as sent.'),
    filters: ['period', 'location', 'category'],
    columns: [
      { key: 'received_at', label: tKey('Received on'), type: 'datetime' },
      { key: 'number', label: tKey('Transfer'), type: 'text', link: 'transfer' },
      { key: 'from_location', label: tKey('From'), type: 'text' },
      { key: 'to_location', label: tKey('To'), type: 'text' },
      { key: 'label', label: tKey('Item'), type: 'text', flex: 1.2 },
      { key: 'sent', label: tKey('Sent'), type: 'qty', total: true },
      { key: 'received', label: tKey('Received'), type: 'qty', total: true },
      { key: 'difference', label: tKey('Difference'), type: 'qty', total: true },
      { key: 'value', label: tKey('Value'), type: 'money', total: true, cost: true },
      { key: 'note', label: tKey('Note'), type: 'text' },
    ],
  },
  {
    key: 'count_variance',
    group: 'inventory',
    title: tKey('Count differences'),
    description: tKey(
      'Stock counts posted in the period: what was found against what was expected.'
    ),
    filters: ['period', 'location', 'category'],
    columns: [
      { key: 'posted_at', label: tKey('Posted'), type: 'datetime' },
      { key: 'number', label: tKey('Count'), type: 'text', link: 'count' },
      { key: 'location', label: tKey('Location'), type: 'text' },
      { key: 'label', label: tKey('Item'), type: 'text', flex: 1.2 },
      { key: 'sku', label: tKey('SKU'), type: 'text' },
      { key: 'expected', label: tKey('Expected'), type: 'qty', total: true },
      { key: 'counted', label: tKey('Counted'), type: 'qty', total: true },
      { key: 'difference', label: tKey('Difference'), type: 'qty', total: true },
      { key: 'value', label: tKey('Value'), type: 'money', total: true, cost: true },
    ],
  },

  // Purchasing ------------------------------------------------------------
  {
    key: 'open_purchase_orders',
    group: 'purchasing',
    title: tKey('Open purchase orders'),
    description: tKey('Placed and not fully received. Dates don’t apply.'),
    filters: ['location'],
    columns: [
      { key: 'number', label: tKey('Order'), type: 'text', link: 'purchase_order' },
      { key: 'supplier', label: tKey('Supplier'), type: 'text', flex: 1.2 },
      { key: 'location', label: tKey('Deliver to'), type: 'text' },
      { key: 'status', label: tKey('Status'), type: 'status' },
      { key: 'ordered_at', label: tKey('Ordered on'), type: 'datetime' },
      { key: 'expected_at', label: tKey('Expected on'), type: 'date' },
      { key: 'overdue', label: tKey('Late'), type: 'bool' },
      { key: 'ordered', label: tKey('Ordered'), type: 'qty', total: true },
      { key: 'received', label: tKey('Received'), type: 'qty', total: true },
      { key: 'outstanding', label: tKey('Still to come'), type: 'qty', total: true },
      {
        key: 'outstanding_value',
        label: tKey('Value to come'),
        type: 'amount',
        currencyKey: 'currency',
        purchaseCost: true,
      },
      {
        key: 'outstanding_base',
        label: tKey('Value (base)'),
        type: 'money',
        total: true,
        purchaseCost: true,
      },
    ],
  },
  {
    key: 'received_vs_ordered',
    group: 'purchasing',
    title: tKey('Received vs ordered'),
    description: tKey('Orders placed in the period and how much of them arrived.'),
    filters: ['period', 'location'],
    columns: [
      { key: 'number', label: tKey('Order'), type: 'text', link: 'purchase_order' },
      { key: 'supplier', label: tKey('Supplier'), type: 'text', flex: 1.2 },
      { key: 'location', label: tKey('Deliver to'), type: 'text' },
      { key: 'status', label: tKey('Status'), type: 'status' },
      { key: 'ordered_at', label: tKey('Ordered on'), type: 'datetime' },
      { key: 'ordered', label: tKey('Ordered'), type: 'qty', total: true },
      { key: 'received', label: tKey('Received'), type: 'qty', total: true },
      { key: 'fill_pct', label: tKey('Filled'), type: 'percent' },
      {
        key: 'ordered_base',
        label: tKey('Ordered value'),
        type: 'money',
        total: true,
        purchaseCost: true,
      },
      {
        key: 'received_base',
        label: tKey('Received value'),
        type: 'money',
        total: true,
        purchaseCost: true,
      },
    ],
  },
  {
    key: 'supplier_spend',
    group: 'purchasing',
    title: tKey('Spend by supplier'),
    description: tKey(
      'Goods received less returns, in the invoice currency and in the base currency.'
    ),
    filters: ['period', 'location', 'currency'],
    columns: [
      { key: 'supplier', label: tKey('Supplier'), type: 'text', flex: 1.2 },
      { key: 'currency', label: tKey('Currency'), type: 'text' },
      { key: 'receipts', label: tKey('Receipts'), type: 'count', total: true },
      { key: 'units', label: tKey('Units'), type: 'qty', total: true },
      { key: 'received', label: tKey('Received'), type: 'amount', currencyKey: 'currency' },
      { key: 'returned', label: tKey('Returned'), type: 'amount', currencyKey: 'currency' },
      { key: 'net', label: tKey('Net'), type: 'amount', currencyKey: 'currency' },
      { key: 'net_base', label: tKey('Net (base)'), type: 'money', total: true },
    ],
    chart: {
      kind: 'top',
      type: 'bar',
      horizontal: true,
      x: 'supplier',
      series: [{ key: 'net_base', label: tKey('Net (base)') }],
    },
  },

  // Clients ---------------------------------------------------------------
  {
    key: 'top_clients',
    group: 'clients',
    title: tKey('Top clients'),
    description: tKey('Who spent the most in the period (net of refunds).'),
    filters: ['period', 'location'],
    columns: [
      { key: 'client', label: tKey('Client'), type: 'text', flex: 1.2, link: 'client' },
      { key: 'phone', label: tKey('Phone'), type: 'text' },
      { key: 'visits', label: tKey('Visits'), type: 'count', total: true },
      { key: 'net', label: tKey('Net spent'), type: 'money', total: true },
      { key: 'avg_ticket', label: tKey('Average sale'), type: 'money', ratio: ['net', 'visits'] },
      { key: 'last_visit', label: tKey('Last visit'), type: 'datetime' },
      { key: 'lifetime_visits', label: tKey('Visits (all time)'), type: 'count' },
      { key: 'lifetime_spent', label: tKey('Spent (all time)'), type: 'money' },
    ],
    chart: {
      kind: 'top',
      type: 'bar',
      horizontal: true,
      x: 'client',
      series: [{ key: 'net', label: tKey('Net spent') }],
    },
  },
  {
    key: 'new_vs_returning',
    group: 'clients',
    title: tKey('New vs returning clients'),
    description: tKey('New = their first purchase ever was in that period.'),
    filters: ['period', 'location', 'group'],
    columns: [
      { key: 'period', label: tKey('Period'), type: 'period' },
      { key: 'new_clients', label: tKey('New clients'), type: 'count', total: true },
      { key: 'returning_clients', label: tKey('Returning'), type: 'count', total: true },
      { key: 'client_sales', label: tKey('Client sales'), type: 'count', total: true },
      { key: 'walk_in_sales', label: tKey('Walk-in sales'), type: 'count', total: true },
      { key: 'new_net', label: tKey('From new'), type: 'money', total: true },
      { key: 'returning_net', label: tKey('From returning'), type: 'money', total: true },
      { key: 'walk_in_net', label: tKey('Walk-ins'), type: 'money', total: true },
    ],
    chart: {
      kind: 'time',
      type: 'bar',
      x: 'period',
      stacked: true,
      series: [
        { key: 'new_clients', label: tKey('New') },
        { key: 'returning_clients', label: tKey('Returning') },
      ],
    },
  },
  {
    key: 'lapsed_clients',
    group: 'clients',
    title: tKey('Lapsed clients'),
    description: tKey('Bought before, but not in the chosen number of days (all locations).'),
    filters: ['days'],
    columns: [
      { key: 'client', label: tKey('Client'), type: 'text', flex: 1.2, link: 'client' },
      { key: 'phone', label: tKey('Phone'), type: 'text' },
      { key: 'email', label: tKey('Email'), type: 'text' },
      { key: 'visits', label: tKey('Visits'), type: 'count' },
      { key: 'total_spent', label: tKey('Spent'), type: 'money', total: true },
      { key: 'avg_ticket', label: tKey('Average sale'), type: 'money' },
      { key: 'last_visit_at', label: tKey('Last visit'), type: 'datetime' },
      { key: 'days_since', label: tKey('Days since'), type: 'count' },
      { key: 'sms_consent', label: tKey('SMS ok'), type: 'bool' },
      { key: 'whatsapp_consent', label: tKey('WhatsApp ok'), type: 'bool' },
    ],
  },

  // Staff -----------------------------------------------------------------
  {
    key: 'sales_by_staff',
    group: 'staff',
    title: tKey('Sales per staff'),
    description: tKey('By the seller on each line (the cashier unless someone else was picked).'),
    filters: SALES_FILTERS,
    columns: [{ key: 'label', label: tKey('Seller'), type: 'text', flex: 1.2 }, ...salesColumns()],
    chart: NET_TOP,
  },
  {
    key: 'commissions',
    group: 'staff',
    title: tKey('Commissions'),
    description: tKey(
      'From the commission ledger, by the day earned. Paid = in a paid payroll run.'
    ),
    filters: ['period', 'location', 'staff'],
    columns: [
      { key: 'staff', label: tKey('Staff'), type: 'text', flex: 1.2 },
      { key: 'lines', label: tKey('Lines'), type: 'count', total: true },
      { key: 'sales', label: tKey('Sold (before tax)'), type: 'money', total: true },
      { key: 'earned', label: tKey('Earned'), type: 'money', total: true },
      { key: 'reversed', label: tKey('Taken back'), type: 'money', total: true },
      { key: 'net', label: tKey('Net'), type: 'money', total: true },
      { key: 'paid', label: tKey('Paid'), type: 'money', total: true },
      { key: 'unpaid', label: tKey('Not paid yet'), type: 'money', total: true },
    ],
    chart: {
      kind: 'top',
      type: 'bar',
      horizontal: true,
      x: 'staff',
      series: [{ key: 'net', label: tKey('Net') }],
    },
  },
  {
    key: 'hours',
    group: 'staff',
    title: tKey('Hours worked'),
    description: tKey(
      'Closed shifts by the day they started; overtime by the business rule, counting only days in the period.'
    ),
    filters: ['period', 'location', 'staff'],
    columns: [
      { key: 'staff', label: tKey('Staff'), type: 'text', flex: 1.2 },
      { key: 'shifts', label: tKey('Shifts'), type: 'count', total: true },
      { key: 'days', label: tKey('Days'), type: 'count', total: true },
      { key: 'hours', label: tKey('Hours'), type: 'hours', total: true },
      { key: 'regular_hours', label: tKey('Regular'), type: 'hours', total: true },
      { key: 'overtime_hours', label: tKey('Overtime'), type: 'hours', total: true },
      { key: 'open_shifts', label: tKey('Still open'), type: 'count', total: true },
    ],
    chart: {
      kind: 'top',
      type: 'bar',
      horizontal: true,
      stacked: true,
      x: 'staff',
      series: [
        { key: 'regular_hours', label: tKey('Regular') },
        { key: 'overtime_hours', label: tKey('Overtime') },
      ],
    },
  },
  {
    key: 'payroll_summary',
    group: 'staff',
    title: tKey('Payroll summary'),
    description: tKey('Payroll runs paid in the period, with the net paid in each currency.'),
    filters: ['period'],
    columns: [
      { key: 'number', label: tKey('Run'), type: 'text', link: 'payroll_run' },
      { key: 'period_start', label: tKey('From'), type: 'date' },
      { key: 'period_end', label: tKey('To'), type: 'date' },
      { key: 'paid_at', label: tKey('Paid on'), type: 'datetime' },
      { key: 'staff_count', label: tKey('People'), type: 'count' },
      { key: 'base_pay', label: tKey('Base & hours'), type: 'money', total: true },
      { key: 'overtime_pay', label: tKey('Overtime'), type: 'money', total: true },
      { key: 'commissions', label: tKey('Commissions'), type: 'money', total: true },
      { key: 'bonuses', label: tKey('Bonuses'), type: 'money', total: true },
      { key: 'deductions', label: tKey('Deductions'), type: 'money', total: true },
      { key: 'advances', label: tKey('Advances'), type: 'money', total: true },
      { key: 'gross', label: tKey('Gross'), type: 'money', total: true },
      { key: 'net', label: tKey('Net'), type: 'money', total: true },
      { key: 'paid_in', label: tKey('Paid in'), type: 'text', flex: 1.2, sortable: false },
    ],
  },

  // Cash ------------------------------------------------------------------
  {
    key: 'register_sessions',
    group: 'cash',
    title: tKey('Register sessions'),
    description: tKey(
      'Till sessions opened in the period, per currency in the drawer. Open sessions show what is expected now.'
    ),
    filters: ['period', 'location', 'staff', 'currency'],
    columns: [
      { key: 'number', label: tKey('Session'), type: 'text' },
      { key: 'register', label: tKey('Till'), type: 'text' },
      { key: 'location', label: tKey('Location'), type: 'text' },
      { key: 'status', label: tKey('Status'), type: 'status' },
      { key: 'opened_at', label: tKey('Opened on'), type: 'datetime' },
      { key: 'opened_by', label: tKey('By'), type: 'text' },
      { key: 'closed_at', label: tKey('Closed on'), type: 'datetime' },
      { key: 'currency', label: tKey('Currency'), type: 'text' },
      { key: 'opening_float', label: tKey('Float'), type: 'amount', currencyKey: 'currency' },
      { key: 'cash_sales', label: tKey('Cash sales'), type: 'amount', currencyKey: 'currency' },
      { key: 'change_given', label: tKey('Change given'), type: 'amount', currencyKey: 'currency' },
      { key: 'cash_refunds', label: tKey('Cash refunds'), type: 'amount', currencyKey: 'currency' },
      { key: 'cash_in', label: tKey('Cash in'), type: 'amount', currencyKey: 'currency' },
      { key: 'cash_out', label: tKey('Cash out'), type: 'amount', currencyKey: 'currency' },
      { key: 'expected', label: tKey('Expected'), type: 'amount', currencyKey: 'currency' },
      { key: 'counted', label: tKey('Counted'), type: 'amount', currencyKey: 'currency' },
      {
        key: 'difference',
        label: tKey('Over / short'),
        type: 'amount',
        currencyKey: 'currency',
        signed: true,
      },
    ],
  },
  {
    key: 'cash_over_short',
    group: 'cash',
    title: tKey('Cash over / short'),
    description: tKey('Closed sessions per location and currency (each currency on its own).'),
    filters: ['period', 'location', 'staff', 'currency'],
    columns: [
      { key: 'location', label: tKey('Location'), type: 'text' },
      { key: 'currency', label: tKey('Currency'), type: 'text' },
      { key: 'sessions', label: tKey('Sessions'), type: 'count' },
      { key: 'sessions_over', label: tKey('Over'), type: 'count' },
      { key: 'sessions_short', label: tKey('Short'), type: 'count' },
      { key: 'expected', label: tKey('Expected'), type: 'amount', currencyKey: 'currency' },
      { key: 'counted', label: tKey('Counted'), type: 'amount', currencyKey: 'currency' },
      {
        key: 'over',
        label: tKey('Total over'),
        type: 'amount',
        currencyKey: 'currency',
        signed: true,
      },
      {
        key: 'short',
        label: tKey('Total short'),
        type: 'amount',
        currencyKey: 'currency',
        signed: true,
      },
      { key: 'net', label: tKey('Net'), type: 'amount', currencyKey: 'currency', signed: true },
    ],
  },

  // Tax -------------------------------------------------------------------
  {
    key: 'tax_collected',
    group: 'tax',
    title: tKey('Tax collected'),
    description: tKey(
      'Per rate: tax on sales (on the sale’s day) less tax refunded (on the refund’s day).'
    ),
    filters: [...SALES_FILTERS, 'group'],
    columns: [
      { key: 'period', label: tKey('Period'), type: 'period' },
      { key: 'rate_label', label: tKey('Rate'), type: 'text', sortField: 'tax_rate' },
      { key: 'sales_ex_tax', label: tKey('Sales before tax'), type: 'money', total: true },
      { key: 'tax', label: tKey('Tax'), type: 'money', total: true },
      { key: 'refunded_ex_tax', label: tKey('Refunded before tax'), type: 'money', total: true },
      { key: 'refunded_tax', label: tKey('Tax refunded'), type: 'money', total: true },
      { key: 'net_tax', label: tKey('Net tax'), type: 'money', total: true },
    ],
    chart: {
      kind: 'time',
      type: 'bar',
      x: 'period',
      series: [{ key: 'net_tax', label: tKey('Net tax') }],
    },
  },
];

// Expenses (phase 9b) ------------------------------------------------------
const EXPENSE_FILTERS = ['period', 'location', 'expense_category', 'currency'];
const WHOLE_BUSINESS = tKey('Whole business');

REPORTS.push(
  {
    key: 'expenses_by_category',
    group: 'expenses',
    title: tKey('Expenses by category'),
    description: tKey(
      'Expenses dated in the period (unpaid ones too, void ones never), in the base currency at each expense’s rate.'
    ),
    filters: EXPENSE_FILTERS,
    columns: [
      { key: 'label', label: tKey('Category'), type: 'expense_category', flex: 1.4 },
      { key: 'expenses', label: tKey('Expenses'), type: 'count', total: true },
      { key: 'amount', label: tKey('Amount'), type: 'money', total: true },
      { key: 'unpaid', label: tKey('Still unpaid'), type: 'money', total: true },
      { key: 'share', label: tKey('Share'), type: 'percent' },
    ],
    chart: { kind: 'donut', series: [{ key: 'amount', label: tKey('Expenses') }] },
  },
  {
    key: 'expenses_by_period',
    group: 'expenses',
    title: tKey('Expenses by day, week or month'),
    description: tKey('Expenses over time, by the date of each expense.'),
    filters: [...EXPENSE_FILTERS, 'group'],
    columns: [
      { key: 'label', label: tKey('Period'), type: 'period', sortField: 'key' },
      { key: 'expenses', label: tKey('Expenses'), type: 'count', total: true },
      { key: 'amount', label: tKey('Amount'), type: 'money', total: true },
      { key: 'unpaid', label: tKey('Still unpaid'), type: 'money', total: true },
    ],
    chart: { kind: 'time', type: 'bar', series: [{ key: 'amount', label: tKey('Expenses') }] },
  },
  {
    key: 'expenses_by_location',
    group: 'expenses',
    title: tKey('Expenses by location'),
    description: tKey(
      'Each store, and the expenses of the whole business (for people at every location).'
    ),
    filters: EXPENSE_FILTERS,
    columns: [
      { key: 'label', label: tKey('Location'), type: 'text', empty: WHOLE_BUSINESS },
      { key: 'expenses', label: tKey('Expenses'), type: 'count', total: true },
      { key: 'amount', label: tKey('Amount'), type: 'money', total: true },
      { key: 'unpaid', label: tKey('Still unpaid'), type: 'money', total: true },
      { key: 'share', label: tKey('Share'), type: 'percent' },
    ],
    chart: { kind: 'donut', series: [{ key: 'amount', label: tKey('Expenses') }] },
  },
  {
    key: 'expenses_by_payee',
    group: 'expenses',
    title: tKey('Expenses by payee'),
    description: tKey('Who the money went to, most first.'),
    filters: EXPENSE_FILTERS,
    columns: [
      { key: 'label', label: tKey('Paid to'), type: 'text', flex: 1.4 },
      { key: 'supplier', label: tKey('Supplier'), type: 'text' },
      { key: 'expenses', label: tKey('Expenses'), type: 'count', total: true },
      { key: 'amount', label: tKey('Amount'), type: 'money', total: true },
      { key: 'unpaid', label: tKey('Still unpaid'), type: 'money', total: true },
      { key: 'last_on', label: tKey('Last'), type: 'date' },
    ],
    chart: {
      kind: 'top',
      type: 'bar',
      horizontal: true,
      series: [{ key: 'amount', label: tKey('Expenses') }],
    },
  },
  {
    key: 'unpaid_expenses',
    group: 'expenses',
    title: tKey('Unpaid & overdue expenses'),
    description: tKey('Everything still to pay today, the oldest due date first.'),
    filters: ['location', 'expense_category', 'currency'],
    columns: [
      { key: 'number', label: tKey('Expense'), type: 'text', link: 'expense' },
      { key: 'status', label: tKey('Status'), type: 'status' },
      { key: 'due_on', label: tKey('Due'), type: 'date' },
      { key: 'days_overdue', label: tKey('Days late'), type: 'count' },
      { key: 'spent_on', label: tKey('Date'), type: 'date' },
      { key: 'payee', label: tKey('Paid to'), type: 'text', flex: 1.2 },
      { key: 'category', label: tKey('Category'), type: 'expense_category' },
      { key: 'location', label: tKey('Location'), type: 'text', empty: WHOLE_BUSINESS },
      { key: 'amount', label: tKey('Amount'), type: 'amount', currencyKey: 'currency' },
      { key: 'base_amount', label: tKey('In base currency'), type: 'money', total: true },
    ],
  },
  {
    key: 'profit_and_loss',
    group: 'expenses',
    title: tKey('Profit & loss'),
    description: tKey(
      'Net sales (before tax) − cost of goods sold = gross profit − expenses − payroll = net profit, per location. Business-wide expenses and payroll (paid runs, gross pay, on the day they were paid) are a line of their own.'
    ),
    filters: ['period', 'location'],
    columns: [
      { key: 'label', label: tKey('Location'), type: 'text', empty: WHOLE_BUSINESS },
      { key: 'net_sales', label: tKey('Net sales'), type: 'money', total: true },
      { key: 'cogs', label: tKey('Cost of goods'), type: 'money', total: true },
      { key: 'gross_profit', label: tKey('Gross profit'), type: 'money', total: true },
      { key: 'expenses', label: tKey('Expenses'), type: 'money', total: true },
      { key: 'payroll', label: tKey('Payroll'), type: 'money', total: true },
      { key: 'net_profit', label: tKey('Net profit'), type: 'money', total: true },
      { key: 'net_margin_pct', label: tKey('Net margin'), type: 'percent' },
    ],
    chart: {
      kind: 'top',
      type: 'bar',
      horizontal: true,
      series: [
        { key: 'gross_profit', label: tKey('Gross profit') },
        { key: 'net_profit', label: tKey('Net profit') },
      ],
    },
  }
);

export const REPORTS_BY_KEY = Object.fromEntries(REPORTS.map((r) => [r.key, r]));

export const REPORT_FILTER_KEYS = [
  'period',
  'from',
  'to',
  'group',
  'location',
  'staff',
  'category',
  'expense_category',
  'currency',
  'days',
];

export const REPORT_PERIODS = {
  today: tKey('Today'),
  yesterday: tKey('Yesterday'),
  last_7_days: tKey('Last 7 days'),
  last_30_days: tKey('Last 30 days'),
  this_month: tKey('This month'),
  last_month: tKey('Last month'),
  this_year: tKey('This year'),
  custom: tKey('Pick dates'),
};

export const DEFAULT_PERIOD = 'last_30_days';

export const REPORT_GROUPINGS = {
  day: tKey('By day'),
  week: tKey('By week'),
  month: tKey('By month'),
};

export const DAYS_OPTIONS = [30, 60, 90, 180, 365];

export const DEFAULT_DAYS = { dead_stock: 90, lapsed_clients: 60 };
