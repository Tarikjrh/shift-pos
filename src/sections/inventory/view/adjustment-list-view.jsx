import { useSearchParams } from 'react-router';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { DataGrid } from '@mui/x-data-grid';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { fDateTime } from 'src/utils/format-time';

import { DashboardContent } from 'src/layouts/dashboard';
import { useTranslate, gridLocaleText } from 'src/locales';
import { useServerTable, useBaseCurrency, useWorkingLocation } from 'src/hooks';
import { stockKeys, getErrorMessage, ADJUSTMENT_REASONS, fetchStockAdjustments } from 'src/api';

import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { usePermissions } from 'src/auth/hooks';

import { InventoryTabs } from '../inventory-tabs';
import { AdjustmentDialog } from '../adjustment-dialog';
import { formatQty, locationFilterDef, resolveLocationFilter } from '../stock-utils';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'created_at', direction: 'desc' };

export function AdjustmentListView() {
  const { t } = useTranslate('inventory');
  const router = useRouter();
  const { can } = usePermissions();
  const { format } = useBaseCurrency();
  const working = useWorkingLocation();

  const table = useServerTable({
    queryKey: (params) => stockKeys.adjustments({ ...params, working: working.locationId }),
    fetcher: (params) =>
      fetchStockAdjustments({
        ...params,
        filters: {
          ...params.filters,
          locationId: resolveLocationFilter(params.filters.location, working.locationId),
        },
      }),
    defaultSort: DEFAULT_SORT,
    filterKeys: ['location', 'reason'],
    enabled: !working.isPending,
  });

  const locationId = resolveLocationFilter(table.filters.location, working.locationId);
  // ?open=<id> shows one adjustment (links from movement history land here)
  const [searchParams, setSearchParams] = useSearchParams();
  const openId = searchParams.get('open');
  const setOpenId = (id) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set('open', id);
        else next.delete('open');
        return next;
      },
      { replace: true }
    );

  const filterDefs = [
    locationFilterDef({ locations: working.locations, working: working.location }),
    {
      key: 'reason',
      label: t('Reason'),
      allLabel: t('Any reason'),
      minWidth: 180,
      options: Object.entries(ADJUSTMENT_REASONS).map(([value, r]) => ({
        value,
        label: t(r.label),
      })),
    },
  ];

  const columns = [
    { field: 'number', headerName: t('Number'), width: 150 },
    {
      field: 'created_at',
      headerName: t('When'),
      width: 170,
      valueGetter: (value) => fDateTime(value),
    },
    ...(locationId
      ? []
      : [{ field: 'location_name', headerName: t('Location'), flex: 0.7, minWidth: 130 }]),
    {
      field: 'reason',
      headerName: t('Reason'),
      flex: 0.9,
      minWidth: 160,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, minWidth: 0 }}>
          <Typography variant="body2">
            {ADJUSTMENT_REASONS[row.reason] ? t(ADJUSTMENT_REASONS[row.reason].label) : row.reason}
          </Typography>
          {row.note && (
            <Typography variant="caption" noWrap sx={{ color: 'text.secondary', display: 'block' }}>
              {row.note}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      field: 'line_count',
      headerName: t('Items'),
      width: 80,
      align: 'right',
      headerAlign: 'right',
      sortable: false,
    },
    {
      field: 'units',
      headerName: t('Units in / out'),
      width: 130,
      align: 'right',
      headerAlign: 'right',
      sortable: false,
      renderCell: ({ row }) => (
        <Typography variant="body2">
          <Box component="span" sx={{ color: 'success.main' }}>
            +{formatQty(row.units_in)}
          </Box>
          {' / '}
          <Box component="span" sx={{ color: 'error.main' }}>
            −{formatQty(row.units_out)}
          </Box>
        </Typography>
      ),
    },
    ...(can('products.view_cost')
      ? [
          {
            field: 'value_change',
            headerName: t('Value'),
            width: 120,
            align: 'right',
            headerAlign: 'right',
            sortable: false,
            valueGetter: (value) => format(value),
          },
        ]
      : []),
    {
      field: 'staff_name',
      headerName: t('By'),
      width: 150,
      sortable: false,
      valueGetter: (value) => value ?? '—',
    },
  ];

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('Inventory')}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Stock'), href: paths.dashboard.inventory.root },
          { name: t('Adjustments') },
        ]}
        action={
          can('stock.adjust') && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => router.push(paths.dashboard.inventory.newAdjustment)}
            >
              {t('Adjust stock')}
            </Button>
          )
        }
        sx={{ mb: 3 }}
      />

      <InventoryTabs sx={{ mb: 3 }} />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search number, note or item…')}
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
          onRowClick={({ row }) => setOpenId(row.id)}
          localeText={{ ...gridLocaleText(), noRowsLabel: t('No adjustments yet') }}
          sx={{
            border: 0,
            '& .MuiDataGrid-row': { cursor: 'pointer' },
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 52 },
          }}
        />
      </Card>

      <AdjustmentDialog adjustmentId={openId} onClose={() => setOpenId(null)} />
    </DashboardContent>
  );
}
