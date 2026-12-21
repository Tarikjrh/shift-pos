import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import { DataGrid } from '@mui/x-data-grid';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { fDateTime } from 'src/utils/format-time';

import { DashboardContent } from 'src/layouts/dashboard';
import { useTranslate, gridLocaleText } from 'src/locales';
import { useServerTable, useBaseCurrency, useWorkingLocation } from 'src/hooks';
import {
  stockKeys,
  MOVEMENT_TYPES,
  getErrorMessage,
  fetchStockLevels,
  fetchVariantLabel,
  ADJUSTMENT_REASONS,
  fetchStockMovements,
} from 'src/api';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { usePermissions } from 'src/auth/hooks';

import { InventoryTabs } from '../inventory-tabs';
import {
  formatQty,
  formatSignedQty,
  locationFilterDef,
  resolveLocationFilter,
} from '../stock-utils';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'created_at', direction: 'desc' };

/** Where a movement's document lives in the app. */
export function referenceUrl(row) {
  if (!row.reference_id) return null;
  if (row.reference_type === 'stock_transfer')
    return paths.dashboard.inventory.transfer(row.reference_id);
  if (row.reference_type === 'stock_count')
    return paths.dashboard.inventory.count(row.reference_id);
  if (row.reference_type === 'stock_adjustment')
    return `${paths.dashboard.inventory.adjustments}?location=all&open=${row.reference_id}`;
  if (row.reference_type === 'sale') return paths.dashboard.sales.detail(row.reference_id);
  return null;
}

export function MovementListView() {
  const { t } = useTranslate('inventory');
  const router = useRouter();
  const { can } = usePermissions();
  const { format } = useBaseCurrency();
  const working = useWorkingLocation();

  const table = useServerTable({
    queryKey: (params) => stockKeys.movements({ ...params, working: working.locationId }),
    fetcher: (params) =>
      fetchStockMovements({
        ...params,
        filters: {
          ...params.filters,
          locationId: resolveLocationFilter(params.filters.location, working.locationId),
        },
      }),
    defaultSort: DEFAULT_SORT,
    filterKeys: ['location', 'type', 'variant'],
    enabled: !working.isPending,
  });

  const variantId = table.filters.variant;
  const locationId = resolveLocationFilter(table.filters.location, working.locationId);

  const variant = useQuery({
    queryKey: stockKeys.variant(variantId),
    queryFn: () => fetchVariantLabel(variantId),
    enabled: !!variantId,
  });
  const levels = useQuery({
    queryKey: stockKeys.levels({ variantId, page: 0, pageSize: 50, filters: {} }),
    queryFn: () => fetchStockLevels({ page: 0, pageSize: 50, q: '', filters: { variantId } }),
    enabled: !!variantId,
  });

  const filterDefs = [
    locationFilterDef({ locations: working.locations, working: working.location }),
    {
      key: 'type',
      label: t('Type'),
      allLabel: t('All movements'),
      minWidth: 170,
      options: Object.entries(MOVEMENT_TYPES).map(([value, label]) => ({ value, label: t(label) })),
    },
  ];

  const columns = [
    {
      field: 'created_at',
      headerName: t('When'),
      width: 170,
      valueGetter: (value) => fDateTime(value),
    },
    ...(variantId
      ? []
      : [
          {
            field: 'label',
            headerName: t('Item'),
            flex: 1.4,
            minWidth: 200,
            renderCell: ({ row }) => (
              <Box sx={{ minWidth: 0, py: 1 }}>
                <Link
                  component={RouterLink}
                  href={`${paths.dashboard.inventory.movements}?variant=${row.variant_id}${table.filters.location ? `&location=${table.filters.location}` : ''}`}
                  variant="subtitle2"
                  color="inherit"
                  noWrap
                  onClick={(e) => e.stopPropagation()}
                  sx={{ display: 'block' }}
                >
                  {row.label}
                </Link>
                {row.sku && (
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {row.sku}
                  </Typography>
                )}
              </Box>
            ),
          },
        ]),
    ...(locationId
      ? []
      : [
          {
            field: 'location_name',
            headerName: t('Location'),
            flex: 0.7,
            minWidth: 130,
            sortable: false,
          },
        ]),
    {
      field: 'type',
      headerName: t('Type'),
      flex: 0.9,
      minWidth: 160,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1 }}>
          <Typography variant="body2">
            {MOVEMENT_TYPES[row.type] ? t(MOVEMENT_TYPES[row.type]) : row.type}
          </Typography>
          {row.reason && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {ADJUSTMENT_REASONS[row.reason]
                ? t(ADJUSTMENT_REASONS[row.reason].label)
                : row.reason}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      field: 'quantity',
      headerName: t('Change'),
      width: 100,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => (
        <Typography
          variant="subtitle2"
          sx={{ color: Number(row.quantity) < 0 ? 'error.main' : 'success.main' }}
        >
          {formatSignedQty(row.quantity)}
        </Typography>
      ),
    },
    {
      field: 'on_hand_after',
      headerName: t('On hand after'),
      width: 120,
      align: 'right',
      headerAlign: 'right',
      sortable: false,
      valueGetter: (value) => formatQty(value),
    },
    ...(can('products.view_cost')
      ? [
          {
            field: 'unit_cost',
            headerName: t('Unit cost'),
            width: 110,
            align: 'right',
            headerAlign: 'right',
            sortable: false,
            valueGetter: (value) => format(value),
          },
        ]
      : []),
    {
      field: 'reference_number',
      headerName: t('Document'),
      width: 150,
      sortable: false,
      renderCell: ({ row }) => {
        const url = referenceUrl(row);
        if (!row.reference_number) return '—';
        return url ? (
          <Link
            component={RouterLink}
            href={url}
            variant="body2"
            onClick={(e) => e.stopPropagation()}
          >
            {row.reference_number}
          </Link>
        ) : (
          row.reference_number
        );
      },
    },
    {
      field: 'staff_name',
      headerName: t('By'),
      width: 140,
      sortable: false,
      valueGetter: (value) => value ?? '—',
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
          { name: t('Movements') },
        ]}
        sx={{ mb: 3 }}
      />

      <InventoryTabs sx={{ mb: 3 }} />

      {variantId && (
        <Card sx={{ p: 2.5, mb: 3 }}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}
          >
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="overline" sx={{ color: 'text.secondary' }}>
                {t('Movement history')}
              </Typography>
              <Typography variant="h6" noWrap>
                {variant.data?.label ?? (variant.isPending ? '…' : t('Unknown item'))}
              </Typography>
              {variant.data?.sku && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {variant.data.sku}
                </Typography>
              )}
            </Box>
            <Button
              size="small"
              color="inherit"
              startIcon={<Iconify icon="mingcute:close-line" />}
              onClick={() => table.setFilter('variant', '')}
            >
              {t('All items')}
            </Button>
          </Stack>
          {!!levels.data?.rows?.length && (
            <Box sx={{ mt: 2, gap: 1, display: 'flex', flexWrap: 'wrap' }}>
              {levels.data.rows.map((l) => (
                <Chip
                  key={l.id}
                  variant={l.location_id === locationId ? 'filled' : 'outlined'}
                  label={t('{{location}}: {{qty}}', {
                    location: l.location_name,
                    qty: formatQty(l.on_hand),
                  })}
                  onClick={() => table.setFilter('location', l.location_id)}
                />
              ))}
            </Box>
          )}
        </Card>
      )}

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search item, document or note…')}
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
          onRowClick={({ row }) => {
            const url = referenceUrl(row);
            if (url) router.push(url);
          }}
          localeText={{ ...gridLocaleText(), noRowsLabel: t('No stock movements') }}
          sx={{
            border: 0,
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 52 },
          }}
        />
      </Card>

      {variantId && !variant.isPending && !variant.data && (
        <Label color="warning" sx={{ mt: 2 }}>
          {t('This item no longer exists')}
        </Label>
      )}
    </DashboardContent>
  );
}
