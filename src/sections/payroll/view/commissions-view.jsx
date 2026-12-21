import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Table from '@mui/material/Table';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { DataGrid } from '@mui/x-data-grid';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { fDate } from 'src/utils/format-time';

import { DashboardContent } from 'src/layouts/dashboard';
import { useTranslate, gridLocaleText } from 'src/locales';
import { useCurrencies, useServerTable, useWorkingLocation } from 'src/hooks';
import {
  businessKeys,
  fetchBusiness,
  commissionKeys,
  getErrorMessage,
  COMMISSION_KINDS,
  fetchCommissionSummary,
  fetchCommissionEntries,
  fetchCommissionStatement,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { locationFilterDef, resolveLocationFilter } from 'src/sections/inventory/stock-utils';

import { usePermissions } from 'src/auth/hooks';

import { datesToIso, formatPeriod } from '../payroll-utils';
import {
  tablePeriod,
  StaffHeader,
  useStaffOptions,
  periodFilterDef,
  staffOptionLabel,
  CustomPeriodFields,
} from '../payroll-shared';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'earned_at', direction: 'desc' };

export function CommissionsView() {
  const { t } = useTranslate('staff');
  const { can, canAny } = usePermissions();
  const { format, base } = useCurrencies();
  const seeAll = canAny(['commissions.view_all', 'payroll.view', 'payroll.run']);
  const working = useWorkingLocation();
  const staff = useStaffOptions(seeAll);
  const business = useQuery({ queryKey: businessKeys.detail, queryFn: fetchBusiness });
  const [printing, setPrinting] = useState(null);

  const resolve = (filters) => ({
    dates: tablePeriod({ filters }, 'this_month'),
    locationId: seeAll ? resolveLocationFilter(filters.location || 'all', null) : null,
  });

  const table = useServerTable({
    queryKey: commissionKeys.list,
    fetcher: (params) => {
      const { dates, locationId } = resolve(params.filters);
      return fetchCommissionEntries({
        ...params,
        filters: {
          ...datesToIso(dates),
          locationId,
          staffId: params.filters.staff || null,
          kind: params.filters.kind || null,
        },
      });
    },
    defaultSort: DEFAULT_SORT,
    filterKeys: ['period', 'from', 'to', 'location', 'staff', 'kind'],
  });

  const { dates, locationId } = resolve(table.filters);
  const range = datesToIso(dates);

  const summary = useQuery({
    queryKey: commissionKeys.summary({ dates, locationId }),
    queryFn: () => fetchCommissionSummary({ from: range.from, to: range.to, locationId }),
    enabled: !!dates,
  });

  const printStatement = async (row) => {
    setPrinting(row.staff_id);
    try {
      const [entries, { downloadCommissionStatement }] = await Promise.all([
        fetchCommissionStatement({ staffId: row.staff_id, from: range.from, to: range.to }),
        import('../payroll-pdf'),
      ]);
      await downloadCommissionStatement({
        business: business.data,
        staffName: row.staff_name,
        period: formatPeriod(dates.from, dates.to),
        entries,
        currencies: base ? [base] : [],
      });
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setPrinting(null);
    }
  };

  const filterDefs = [
    periodFilterDef('this_month'),
    ...(seeAll
      ? [
          {
            ...locationFilterDef({ locations: working.locations, working: null }),
            allLabel: t('All locations'),
          },
          {
            key: 'staff',
            label: t('Who'),
            allLabel: t('Everyone'),
            minWidth: 170,
            options: (staff.data ?? []).map((s) => ({ value: s.id, label: staffOptionLabel(s) })),
          },
        ]
      : []),
    {
      key: 'kind',
      label: t('What'),
      allLabel: t('Everything'),
      minWidth: 150,
      options: Object.entries(COMMISSION_KINDS).map(([value, label]) => ({
        value,
        label: t(label),
      })),
    },
  ];
  const chipDefs = [
    ...filterDefs,
    { key: 'from', label: t('From') },
    { key: 'to', label: t('To') },
  ];

  const columns = [
    {
      field: 'earned_at',
      headerName: t('When'),
      width: 120,
      renderCell: ({ row }) => fDate(row.earned_at),
    },
    {
      field: 'staff_name',
      headerName: t('Who'),
      flex: 0.8,
      minWidth: 130,
    },
    {
      field: 'sale_number',
      headerName: t('Receipt'),
      width: 150,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1 }}>
          <Typography
            component={can('sales.view_all') || can('sales.view_own') ? RouterLink : 'span'}
            href={paths.dashboard.sales.detail(row.sale_id)}
            variant="body2"
            sx={{ color: 'inherit' }}
          >
            {row.sale_number}
          </Typography>
          {row.refund_number && (
            <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary' }}>
              {row.refund_number}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      field: 'item_name',
      headerName: t('Item'),
      flex: 1.2,
      minWidth: 180,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, minWidth: 0 }}>
          <Typography variant="body2" noWrap>
            {Number(row.quantity)} × {row.item_name}
          </Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {COMMISSION_KINDS[row.kind] ? t(COMMISSION_KINDS[row.kind]) : row.kind}
            {row.rate_type &&
              ` · ${
                row.rate_type === 'percent'
                  ? t('{{rate}}% of {{amount}}', {
                      rate: Number(row.rate),
                      amount: format(row.base_amount, row.currency),
                    })
                  : t('{{amount}} per item', { amount: format(row.rate, row.currency) })
              }`}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'payroll_number',
      headerName: t('Payroll'),
      width: 130,
      sortable: false,
      renderCell: ({ row }) =>
        row.payroll_number ? (
          <Label variant="soft" color={row.payroll_status === 'paid' ? 'success' : 'default'}>
            {row.payroll_number}
          </Label>
        ) : (
          <Typography variant="caption" sx={{ color: 'text.disabled' }}>
            {t('Not in a run yet')}
          </Typography>
        ),
    },
    {
      field: 'amount',
      headerName: t('Commission'),
      width: 120,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => (
        <Typography
          variant="body2"
          sx={{ color: Number(row.amount) < 0 ? 'error.main' : 'text.primary' }}
        >
          {format(row.amount, row.currency)}
        </Typography>
      ),
    },
  ];

  const currency = base?.code;

  return (
    <DashboardContent>
      <StaffHeader
        links={[{ name: t('Commissions') }]}
        action={
          <Button
            component={RouterLink}
            href={paths.dashboard.staffCommissionRules}
            variant="outlined"
            startIcon={<Iconify icon="solar:settings-bold" />}
          >
            {t('Rules')}
          </Button>
        }
      />

      <Card sx={{ mb: 3 }}>
        <ListFilters table={table} filters={filterDefs}>
          <CustomPeriodFields table={table} />
        </ListFilters>
        <ListFiltersResult table={table} filters={chipDefs} />

        <CardHeader
          title={t('Statements')}
          subheader={t(
            'Commission is on the price before tax. Refunds and voids take it back; a seller change moves it.'
          )}
          sx={{ pt: 0 }}
        />
        {summary.error && (
          <Alert severity="error" sx={{ m: 2.5 }}>
            {getErrorMessage(summary.error)}
          </Alert>
        )}
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small" sx={{ mt: 2 }}>
            <TableHead>
              <TableRow>
                <TableCell>{t('Who')}</TableCell>
                <TableCell align="right">{t('Lines')}</TableCell>
                <TableCell align="right">{t('Sold (before tax)')}</TableCell>
                <TableCell align="right">{t('Earned')}</TableCell>
                <TableCell align="right">{t('Taken back')}</TableCell>
                <TableCell align="right">{t('Net')}</TableCell>
                <TableCell align="right">{t('Not paid yet')}</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {(summary.data ?? []).map((row) => (
                <TableRow key={row.staff_id} hover>
                  <TableCell>{row.staff_name}</TableCell>
                  <TableCell align="right">{row.lines}</TableCell>
                  <TableCell align="right">{format(row.sales, currency)}</TableCell>
                  <TableCell align="right">{format(row.earned, currency)}</TableCell>
                  <TableCell align="right" sx={{ color: 'error.main' }}>
                    {Number(row.reversed) ? format(row.reversed, currency) : '—'}
                  </TableCell>
                  <TableCell align="right">
                    <strong>{format(row.net, currency)}</strong>
                  </TableCell>
                  <TableCell align="right">{format(row.unpaid, currency)}</TableCell>
                  <TableCell align="right">
                    <Button
                      size="small"
                      color="inherit"
                      loading={printing === row.staff_id}
                      startIcon={<Iconify icon="solar:download-bold" />}
                      onClick={() => printStatement(row)}
                    >
                      {t('Statement')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {summary.data?.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} sx={{ color: 'text.secondary', py: 3 }}>
                    {t(
                      'No commission in this period. Commission comes from the rules (Rules button) on sales made since commissions started.'
                    )}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Box>
      </Card>

      <Card>
        <CardHeader title={t('Ledger')} sx={{ mb: 1 }} />
        {table.error && (
          <Alert severity="error" sx={{ mx: 2.5, mb: 2 }}>
            {getErrorMessage(table.error)}
          </Alert>
        )}
        <DataGrid
          {...table.gridProps}
          columns={columns}
          autoHeight
          getRowHeight={() => 'auto'}
          disableRowSelectionOnClick
          disableColumnMenu
          localeText={{ ...gridLocaleText(), noRowsLabel: t('No commission in this period') }}
          sx={{
            border: 0,
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 52 },
          }}
        />
      </Card>
    </DashboardContent>
  );
}
