import dayjs from 'dayjs';
import { useMemo, useCallback } from 'react';

import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { fDate, fDateTime } from 'src/utils/format-time';

import { formatMoney } from 'src/money';
import { useCurrencies } from 'src/hooks';
import { tKey, useTranslate } from 'src/locales';

import { Label } from 'src/components/label';

import { formatQty } from 'src/sections/inventory/stock-utils';

import { english, formatPeriodLabel } from './report-utils';

// ----------------------------------------------------------------------

const STATUS_COLORS = {
  low: 'warning',
  out: 'error',
  negative: 'error',
  open: 'success',
  closed: 'default',
  ordered: 'info',
  partially_received: 'warning',
  received: 'success',
  closed_po: 'default',
  unpaid: 'warning',
  overdue: 'error',
};

const STATUS_LABELS = {
  low: tKey('Low'),
  out: tKey('Out of stock'),
  negative: tKey('Below zero'),
  open: tKey('Open'),
  closed: tKey('Closed'),
  ordered: tKey('Ordered'),
  partially_received: tKey('Partly received'),
  received: tKey('Received'),
  unpaid: tKey('Unpaid'),
  overdue: tKey('Overdue'),
};

const METHOD_LABELS = {
  cash: tKey('Cash'),
  card: tKey('Card'),
  transfer: tKey('Transfer'),
  other: tKey('Other'),
};

const humanize = (v) =>
  String(v)
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());

const LINKS = {
  sale: (row) => row.sale_id && paths.dashboard.sales.detail(row.sale_id),
  refund: (row) => row.sale_id && paths.dashboard.sales.detail(row.sale_id),
  client: (row) => row.client_id && paths.dashboard.clients.detail(row.client_id),
  purchase_order: (row) =>
    row.purchase_order_id && paths.dashboard.purchasing.order(row.purchase_order_id),
  transfer: (row) => row.transfer_id && paths.dashboard.inventory.transfer(row.transfer_id),
  count: (row) => row.count_id && paths.dashboard.inventory.count(row.count_id),
  payroll_run: (row) => row.run_id && paths.dashboard.staffPayrollRun(row.run_id),
  expense: (row) =>
    row.number &&
    `${paths.dashboard.expenses.root}?location=all&q=${encodeURIComponent(row.number)}`,
};

/**
 * Formats report values: formatValue(column, row) -> text, renderValue(column, row) -> a grid
 * cell (links, labels, negative amounts in red). english: words in English (the PDF export).
 */
export function useReportFormat({ group = 'day', english: inEnglish = false } = {}) {
  const { format: screenFormat, base, byCode } = useCurrencies();
  const { t: translate } = useTranslate('reports');
  const t = inEnglish ? english : translate;
  // The PDF (English, Latin font): plain amounts and English dates whatever the app's language
  // (the screen's format isolates amounts for Arabic, and dayjs follows the app's language).
  const format = useMemo(
    () =>
      inEnglish
        ? (amount, code) =>
            formatMoney(Number(amount), byCode[code] ?? { code: code ?? base?.code, decimals: 2 })
        : screenFormat,
    [inEnglish, screenFormat, byCode, base?.code]
  );

  const formatValue = useCallback(
    (column, row, value = row?.[column.key]) => {
      if (value === null || value === undefined || value === '') {
        // e.g. the location of business-wide expenses: "Whole business"
        if (column.empty) return t(column.empty);
        return column.type === 'bool' ? '' : '—';
      }
      switch (column.type) {
        case 'money':
          return format(value, base?.code);
        case 'amount':
          return format(value, row?.[column.currencyKey]);
        case 'qty':
        case 'count':
          return formatQty(value);
        case 'hours':
          return t('{{hours}} h', { hours: formatQty(value) });
        case 'percent':
          return `${formatQty(Math.round(Number(value) * 100) / 100)}%`;
        case 'datetime':
          return inEnglish
            ? dayjs(value).locale('en').format('DD MMM YYYY h:mm a')
            : fDateTime(value);
        case 'date':
          return inEnglish ? dayjs(value).locale('en').format('DD MMM YYYY') : fDate(value);
        case 'period':
          return formatPeriodLabel(value, group, inEnglish ? undefined : t);
        case 'bool':
          return value ? t('Yes') : '';
        case 'expense_category':
          // "Utilities › Generator": the seeded names in the reader's language
          return String(value)
            .split(' › ')
            .map((name) => (inEnglish ? name : translate(name, { ns: 'expenses' })))
            .join(' › ');
        case 'method':
        case 'status': {
          // the server sometimes sends 'Cash' (initcap) rather than 'cash'
          const key = String(value).toLowerCase();
          const label = (column.type === 'method' ? METHOD_LABELS : STATUS_LABELS)[key];
          return label ? t(label) : humanize(value);
        }
        default:
          return String(value);
      }
    },
    [format, base?.code, group, t, translate, inEnglish]
  );

  const renderValue = useCallback(
    (column, row) => {
      const text = formatValue(column, row);
      const value = row[column.key];
      if (column.type === 'status' && value) {
        return (
          <Label variant="soft" color={STATUS_COLORS[value] ?? 'default'}>
            {text}
          </Label>
        );
      }
      const href = column.link && LINKS[column.link]?.(row);
      if (href) {
        return (
          <Link component={RouterLink} href={href} color="inherit" underline="always">
            {text}
          </Link>
        );
      }
      const negative = ['money', 'amount', 'qty'].includes(column.type) && Number(value) < 0;
      return (
        <Typography
          variant="body2"
          component="span"
          sx={{ color: negative ? 'error.main' : 'inherit', whiteSpace: 'normal' }}
        >
          {text}
        </Typography>
      );
    },
    [formatValue]
  );

  return { formatValue, renderValue, base };
}

/** Grid alignment for a column type. */
export const isNumeric = (column) =>
  ['money', 'amount', 'qty', 'count', 'percent', 'hours'].includes(column.type);
