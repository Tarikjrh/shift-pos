import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { DataGrid } from '@mui/x-data-grid';
import Typography from '@mui/material/Typography';
import LinearProgress from '@mui/material/LinearProgress';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { fDate } from 'src/utils/format-time';

import { DashboardContent } from 'src/layouts/dashboard';
import { useTranslate, gridLocaleText } from 'src/locales';
import { useCurrencies, useServerTable, useWorkingLocation } from 'src/hooks';
import {
  purchasingKeys,
  getErrorMessage,
  fetchPurchaseOrders,
  fetchSupplierOptions,
  PURCHASE_ORDER_STATUSES,
} from 'src/api';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import {
  formatQty,
  locationFilterDef,
  resolveLocationFilter,
} from 'src/sections/inventory/stock-utils';

import { usePermissions } from 'src/auth/hooks';

import { PurchasingTabs } from '../purchasing-tabs';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'created_at', direction: 'desc' };

export function OrderListView() {
  const { t } = useTranslate('purchasing');
  const router = useRouter();
  const { can } = usePermissions();
  const { format, base } = useCurrencies();
  const working = useWorkingLocation();

  const suppliers = useQuery({
    queryKey: purchasingKeys.supplierOptions,
    queryFn: fetchSupplierOptions,
  });

  const table = useServerTable({
    queryKey: (params) => purchasingKeys.orders({ ...params, working: working.locationId }),
    fetcher: (params) =>
      fetchPurchaseOrders({
        ...params,
        filters: {
          ...params.filters,
          locationId: resolveLocationFilter(params.filters.location, working.locationId),
        },
      }),
    defaultSort: DEFAULT_SORT,
    filterKeys: ['location', 'status', 'supplier'],
    enabled: !working.isPending,
  });

  const locationId = resolveLocationFilter(table.filters.location, working.locationId);

  const filterDefs = [
    locationFilterDef({
      locations: working.locations,
      working: working.location,
      label: t('Deliver to'),
    }),
    {
      key: 'status',
      label: t('Status'),
      allLabel: t('Any status'),
      minWidth: 170,
      options: [
        { value: 'open', label: t('Open (not finished)') },
        ...Object.entries(PURCHASE_ORDER_STATUSES).map(([value, s]) => ({
          value,
          label: t(s.label),
        })),
      ],
    },
    {
      key: 'supplier',
      label: t('Supplier'),
      allLabel: t('All suppliers'),
      minWidth: 180,
      options: (suppliers.data ?? []).map((s) => ({ value: s.id, label: s.name })),
    },
  ];

  const columns = [
    {
      field: 'number',
      headerName: t('Number'),
      width: 150,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1 }}>
          <Typography variant="subtitle2">{row.number}</Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {fDate(row.created_at)}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'supplier_name',
      headerName: t('Supplier'),
      flex: 1.2,
      minWidth: 180,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, minWidth: 0 }}>
          <Typography variant="body2" noWrap>
            {row.supplier_name}
          </Typography>
          {row.supplier_reference && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {t('Ref {{reference}}', { reference: row.supplier_reference })}
            </Typography>
          )}
        </Box>
      ),
    },
    ...(locationId
      ? []
      : [
          {
            field: 'location_name',
            headerName: t('Deliver to'),
            flex: 0.7,
            minWidth: 130,
            sortable: false,
          },
        ]),
    {
      field: 'status',
      headerName: t('Status'),
      width: 140,
      sortable: false,
      renderCell: ({ row }) => (
        <Label variant="soft" color={PURCHASE_ORDER_STATUSES[row.status]?.color}>
          {PURCHASE_ORDER_STATUSES[row.status]
            ? t(PURCHASE_ORDER_STATUSES[row.status].label)
            : row.status}
        </Label>
      ),
    },
    {
      field: 'received',
      headerName: t('Received'),
      width: 140,
      sortable: false,
      renderCell: ({ row }) => {
        const percent = Number(row.quantity)
          ? Math.min(100, (Number(row.quantity_received) / Number(row.quantity)) * 100)
          : 0;
        return (
          <Box sx={{ width: 1 }}>
            <Typography variant="caption">
              {formatQty(row.quantity_received)} / {formatQty(row.quantity)}
            </Typography>
            <LinearProgress variant="determinate" value={percent} sx={{ mt: 0.5 }} />
          </Box>
        );
      },
    },
    {
      field: 'expected_at',
      headerName: t('Expected'),
      width: 120,
      valueGetter: (value) => (value ? fDate(value) : '—'),
    },
    {
      field: 'total_base',
      headerName: t('Total'),
      width: 150,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) =>
        row.total === null ? (
          <Typography variant="body2" sx={{ color: 'text.disabled' }}>
            —
          </Typography>
        ) : (
          <Box sx={{ textAlign: 'right' }}>
            <Typography variant="body2">{format(row.total, row.currency)}</Typography>
            {row.currency !== base?.code && (
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {format(row.total_base, base?.code)}
              </Typography>
            )}
          </Box>
        ),
    },
  ];

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('Purchasing')}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Purchase orders') },
        ]}
        action={
          can('purchasing.manage') && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => router.push(paths.dashboard.purchasing.newOrder)}
            >
              {t('New order')}
            </Button>
          )
        }
        sx={{ mb: 3 }}
      />

      <PurchasingTabs sx={{ mb: 3 }} />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search number, supplier or reference…')}
          filters={filterDefs}
        />
        <ListFiltersResult table={table} filters={filterDefs} />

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
          onRowClick={({ row }) => router.push(paths.dashboard.purchasing.order(row.id))}
          localeText={{
            ...gridLocaleText(),
            noRowsLabel:
              table.params.q || Object.keys(table.filters).length
                ? t('Nothing matches these filters')
                : t('No purchase orders yet'),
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
