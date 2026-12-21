import { useCallback } from 'react';

import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { fDate, fDateTime } from 'src/utils/format-time';

import { useCurrencies } from 'src/hooks';

import { Label } from 'src/components/label';

import { formatQty } from 'src/sections/inventory/stock-utils';

import { formatPeriodLabel } from './report-utils';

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
};

/**
 * Formats report values: formatValue(column, row) -> text (also used by the PDF),
 * renderValue(column, row) -> a grid cell (links, labels, negative amounts in red).
 */
export function useReportFormat({ group = 'day' } = {}) {
  const { format, base } = useCurrencies();

  const formatValue = useCallback(
    (column, row, value = row?.[column.key]) => {
      if (value === null || value === undefined || value === '') {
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
          return `${formatQty(value)} h`;
        case 'percent':
          return `${formatQty(Math.round(Number(value) * 100) / 100)}%`;
        case 'datetime':
          return fDateTime(value);
        case 'date':
          return fDate(value);
        case 'period':
          return formatPeriodLabel(value, group);
        case 'bool':
          return value ? 'Yes' : '';
        case 'method':
        case 'status':
          return humanize(value);
        default:
          return String(value);
      }
    },
    [format, base?.code, group]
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
