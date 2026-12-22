import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { DataGrid } from '@mui/x-data-grid';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { fDate, fDateTime } from 'src/utils/format-time';

import { DashboardContent } from 'src/layouts/dashboard';
import { useTranslate, gridLocaleText } from 'src/locales';
import { useServerTable, useWorkingLocation } from 'src/hooks';
import { stockKeys, getErrorMessage, TRANSFER_STATUSES, fetchStockTransfers } from 'src/api';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { usePermissions } from 'src/auth/hooks';

import { InventoryTabs } from '../inventory-tabs';
import { formatQty, locationFilterDef, resolveLocationFilter } from '../stock-utils';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'created_at', direction: 'desc' };

export function TransferListView() {
  const { t } = useTranslate('inventory');
  const router = useRouter();
  const { can } = usePermissions();
  const working = useWorkingLocation();

  const table = useServerTable({
    queryKey: (params) => stockKeys.transfers({ ...params, working: working.locationId }),
    fetcher: (params) =>
      fetchStockTransfers({
        ...params,
        filters: {
          ...params.filters,
          locationId: resolveLocationFilter(params.filters.location, working.locationId),
        },
      }),
    defaultSort: DEFAULT_SORT,
    filterKeys: ['location', 'direction', 'status'],
    enabled: !working.isPending,
  });

  const locationId = resolveLocationFilter(table.filters.location, working.locationId);

  const filterDefs = [
    locationFilterDef({ locations: working.locations, working: working.location }),
    ...(locationId
      ? [
          {
            key: 'direction',
            label: t('Direction'),
            allLabel: t('In and out'),
            options: [
              { value: 'out', label: t('Outgoing') },
              { value: 'in', label: t('Incoming') },
            ],
          },
        ]
      : []),
    {
      key: 'status',
      label: t('Status'),
      allLabel: t('Any status'),
      options: Object.entries(TRANSFER_STATUSES).map(([value, s]) => ({
        value,
        label: t(s.label),
      })),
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
      field: 'route',
      headerName: t('From → To'),
      flex: 1.6,
      minWidth: 280,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ gap: 1, display: 'flex', alignItems: 'center', minWidth: 0 }}>
          <Typography
            variant="body2"
            noWrap
            sx={{ fontWeight: row.from_location_id === locationId ? 600 : 400 }}
          >
            {row.from_location_name}
          </Typography>
          <Iconify
            icon="eva:arrow-forward-fill"
            width={16}
            sx={{
              color: 'text.disabled',
              flexShrink: 0,
              '[dir="rtl"] &': { transform: 'scaleX(-1)' },
            }}
          />
          <Typography
            variant="body2"
            noWrap
            sx={{ fontWeight: row.to_location_id === locationId ? 600 : 400 }}
          >
            {row.to_location_name}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'status',
      headerName: t('Status'),
      width: 170,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ gap: 0.5, display: 'flex', flexWrap: 'wrap' }}>
          <Label variant="soft" color={TRANSFER_STATUSES[row.status]?.color}>
            {TRANSFER_STATUSES[row.status] ? t(TRANSFER_STATUSES[row.status].label) : row.status}
          </Label>
          {row.discrepancies > 0 && (
            <Label variant="soft" color="warning">
              {t('{{count}} differ', { count: row.discrepancies })}
            </Label>
          )}
        </Box>
      ),
    },
    {
      field: 'quantity',
      headerName: t('Items'),
      width: 120,
      align: 'right',
      headerAlign: 'right',
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ textAlign: 'right' }}>
          <Typography variant="body2">
            {t('{{qty}} units', { qty: formatQty(row.quantity) })}
          </Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {t('{{count}} items', { count: row.item_count })}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'sent_at',
      headerName: t('Sent'),
      width: 160,
      valueGetter: (value) => (value ? fDateTime(value) : '—'),
    },
    {
      field: 'received_at',
      headerName: t('Received'),
      width: 160,
      valueGetter: (value) => (value ? fDateTime(value) : '—'),
    },
    {
      field: 'note',
      headerName: t('Note'),
      flex: 1,
      minWidth: 140,
      sortable: false,
      valueGetter: (value) => value ?? '',
    },
  ];

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('Inventory')}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Stock'), href: paths.dashboard.inventory.root },
          { name: t('Transfers') },
        ]}
        action={
          can('stock.transfer') && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => router.push(paths.dashboard.inventory.newTransfer)}
            >
              {t('New transfer')}
            </Button>
          )
        }
        sx={{ mb: 3 }}
      />

      <InventoryTabs sx={{ mb: 3 }} />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search number, note or location…')}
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
          onRowClick={({ row }) => router.push(paths.dashboard.inventory.transfer(row.id))}
          localeText={{ ...gridLocaleText(), noRowsLabel: t('No transfers') }}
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
