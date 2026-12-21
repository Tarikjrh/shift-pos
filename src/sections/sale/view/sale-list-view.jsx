import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import { DataGrid } from '@mui/x-data-grid';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { fDateTime } from 'src/utils/format-time';

import { DashboardContent } from 'src/layouts/dashboard';
import { useTranslate, gridLocaleText } from 'src/locales';
import { useCurrencies, useServerTable, useWorkingLocation } from 'src/hooks';
import {
  saleKeys,
  fetchSales,
  SALE_STATUSES,
  getErrorMessage,
  fetchSaleStaffOptions,
} from 'src/api';

import { Label } from 'src/components/label';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import {
  formatQty,
  ALL_LOCATIONS,
  locationFilterDef,
  resolveLocationFilter,
} from 'src/sections/inventory/stock-utils';

import { usePermissions } from 'src/auth/hooks';

import { periodRange, SALE_PERIODS, METHOD_LABELS } from '../sale-utils';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'completed_at', direction: 'desc' };

export function SaleListView() {
  const { t } = useTranslate('sales');
  const router = useRouter();
  const { can } = usePermissions();
  const { format, currencies } = useCurrencies();
  const working = useWorkingLocation();

  const table = useServerTable({
    queryKey: (params) => saleKeys.list({ ...params, working: working.locationId }),
    fetcher: (params) =>
      fetchSales({
        ...params,
        filters: {
          ...params.filters,
          ...periodRange(params.filters.period),
          locationId:
            params.filters.session || params.filters.client
              ? resolveLocationFilter(params.filters.location || 'all', null)
              : resolveLocationFilter(params.filters.location, working.locationId),
        },
      }),
    defaultSort: DEFAULT_SORT,
    filterKeys: [
      'location',
      'period',
      'status',
      'method',
      'currency',
      'seller',
      'client',
      'session',
    ],
    enabled: !working.isPending,
  });

  const staff = useQuery({
    queryKey: saleKeys.staff(null),
    queryFn: () => fetchSaleStaffOptions(null),
    enabled: can('sales.view_all'),
    staleTime: 5 * 60_000,
  });

  const firstRow = table.gridProps.rows?.[0];

  const locationDef = locationFilterDef({
    locations: working.locations,
    working: working.location,
    label: t('Location'),
  });

  const filterDefs = [
    {
      ...locationDef,
      // a client's or a session's sales are looked up in every store unless one is picked
      allLabel:
        working.location && !table.filters.session && !table.filters.client
          ? t('Working location · {{name}}', { name: working.location.name })
          : t('All locations'),
      options: locationDef.options.map((o) =>
        o.value === ALL_LOCATIONS ? { ...o, label: t('All locations') } : o
      ),
    },
    {
      key: 'period',
      label: t('When'),
      allLabel: t('Any time'),
      minWidth: 150,
      options: Object.entries(SALE_PERIODS).map(([value, label]) => ({ value, label: t(label) })),
    },
    {
      key: 'status',
      label: t('Status'),
      allLabel: t('Any status'),
      minWidth: 150,
      options: Object.entries(SALE_STATUSES).map(([value, s]) => ({ value, label: t(s.label) })),
    },
    {
      key: 'method',
      label: t('Paid by'),
      allLabel: t('Any method'),
      minWidth: 140,
      options: Object.entries(METHOD_LABELS).map(([value, label]) => ({ value, label: t(label) })),
    },
    ...(currencies.length > 1
      ? [
          {
            key: 'currency',
            label: t('Paid in'),
            allLabel: t('Any currency'),
            minWidth: 140,
            options: currencies.map((c) => ({ value: c.code, label: c.code })),
          },
        ]
      : []),
    ...(can('sales.view_all')
      ? [
          {
            key: 'seller',
            label: t('Seller'),
            allLabel: t('Anyone'),
            minWidth: 170,
            options: (staff.data ?? []).map((s) => ({
              value: s.id,
              label:
                s.status === 'active'
                  ? s.display_name
                  : t('{{name}} (inactive)', { name: s.display_name }),
            })),
          },
        ]
      : []),
  ];

  // filters set from elsewhere (a client's profile, a Z report): chips only
  const chipDefs = [
    ...filterDefs,
    {
      key: 'client',
      label: t('Client'),
      formatValue: (v) => (firstRow?.client_id === v ? firstRow.client_name : t('One client')),
    },
    {
      key: 'session',
      label: t('Till session'),
      formatValue: (v) => (firstRow?.session_id === v ? firstRow.session_number : t('One session')),
    },
  ];

  const locationId = resolveLocationFilter(table.filters.location, working.locationId);

  const columns = [
    {
      field: 'number',
      headerName: t('Receipt'),
      width: 170,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1 }}>
          <Typography variant="subtitle2">{row.number}</Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {fDateTime(row.completed_at)}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'client_name',
      headerName: t('Client'),
      flex: 1,
      minWidth: 160,
      renderCell: ({ row }) =>
        row.client_id ? (
          <Typography variant="body2" noWrap>
            {row.client_name}
          </Typography>
        ) : (
          <Typography variant="body2" sx={{ color: 'text.disabled' }}>
            {t('Walk-in')}
          </Typography>
        ),
    },
    {
      field: 'staff_name',
      headerName: t('Cashier'),
      flex: 0.8,
      minWidth: 130,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, minWidth: 0 }}>
          <Typography variant="body2" noWrap>
            {row.staff_name ?? '—'}
          </Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }} noWrap>
            {[locationId ? null : row.location_name, row.register_name].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'payment_methods',
      headerName: t('Paid'),
      width: 150,
      sortable: false,
      renderCell: ({ row }) => (
        <Typography variant="body2" sx={{ color: 'text.secondary' }} noWrap>
          {(row.payment_methods ?? [])
            .map((m) => (METHOD_LABELS[m] ? t(METHOD_LABELS[m]) : m))
            .join(t(', ')) || '—'}
          {row.payment_currencies?.length > 1 ? ` · ${row.payment_currencies.join(' + ')}` : ''}
        </Typography>
      ),
    },
    {
      field: 'status',
      headerName: t('Status'),
      width: 140,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ gap: 0.5, display: 'flex', alignItems: 'center' }}>
          <Label variant="soft" color={SALE_STATUSES[row.status]?.color ?? 'default'}>
            {SALE_STATUSES[row.status] ? t(SALE_STATUSES[row.status].label) : row.status}
          </Label>
          {row.revision_count > 0 && (
            <Label
              variant="outlined"
              title={t('Edited {{count}} times', { count: row.revision_count })}
            >
              {t('Edited')}
            </Label>
          )}
        </Box>
      ),
    },
    {
      field: 'item_count',
      headerName: t('Items'),
      width: 70,
      align: 'right',
      headerAlign: 'right',
      sortable: false,
      valueGetter: (value) => formatQty(value),
    },
    {
      field: 'total',
      headerName: t('Total'),
      width: 140,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => (
        <Box sx={{ textAlign: 'right' }}>
          <Typography
            variant="body2"
            sx={
              row.status === 'voided'
                ? { textDecoration: 'line-through', color: 'text.disabled' }
                : {}
            }
          >
            {format(row.total, row.currency)}
          </Typography>
          {Number(row.refunded_total) > 0 && (
            <Typography variant="caption" sx={{ color: 'warning.main' }}>
              {t('−{{amount}} refunded', { amount: format(row.refunded_total, row.currency) })}
            </Typography>
          )}
        </Box>
      ),
    },
  ];

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('Sales')}
        links={[{ name: t('Dashboard'), href: paths.dashboard.root }, { name: t('Sales') }]}
        sx={{ mb: 3 }}
      />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search receipt number, client, phone or cashier…')}
          filters={filterDefs}
        />
        <ListFiltersResult table={table} filters={chipDefs} searchLabel={t('Search')} />

        {table.error && (
          <Alert severity="error" sx={{ mx: 2.5, mb: 2 }}>
            {getErrorMessage(table.error)}
          </Alert>
        )}

        <DataGrid
          {...table.gridProps}
          loading={table.gridProps.loading || working.isPending}
          columns={columns}
          autoHeight
          getRowHeight={() => 'auto'}
          disableRowSelectionOnClick
          disableColumnMenu
          onRowClick={({ row }) => router.push(paths.dashboard.sales.detail(row.id))}
          localeText={{
            ...gridLocaleText(),
            noRowsLabel:
              table.params.q || Object.keys(table.filters).length
                ? t('Nothing matches these filters')
                : t('No sales yet'),
          }}
          sx={{
            border: 0,
            '& .MuiDataGrid-row': { cursor: 'pointer' },
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 56 },
          }}
        />
      </Card>
    </DashboardContent>
  );
}
