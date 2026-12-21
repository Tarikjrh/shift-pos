import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { DataGrid, GridActionsCellItem } from '@mui/x-data-grid';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { fFromNow } from 'src/utils/format-time';

import { DashboardContent } from 'src/layouts/dashboard';
import { useTranslate, gridLocaleText } from 'src/locales';
import { useServerTable, useBaseCurrency, useWorkingLocation } from 'src/hooks';
import {
  stockKeys,
  brandKeys,
  categoryKeys,
  STOCK_STATUSES,
  getErrorMessage,
  fetchStockLevels,
  fetchBrandOptions,
  fetchCategoryTree,
  categoryWithDescendants,
} from 'src/api';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { usePermissions } from 'src/auth/hooks';

import { ReorderDialog } from '../reorder-dialog';
import { InventoryTabs } from '../inventory-tabs';
import { StartCountDialog } from '../start-count-dialog';
import { formatQty, locationFilterDef, resolveLocationFilter } from '../stock-utils';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'label', direction: 'asc' };

export function StockListView() {
  const { t } = useTranslate('inventory');
  const router = useRouter();
  const { can, canAny } = usePermissions();
  const { format } = useBaseCurrency();
  const working = useWorkingLocation();

  const [reorderOf, setReorderOf] = useState(null);
  const [startingCount, setStartingCount] = useState(false);

  const tree = useQuery({ queryKey: categoryKeys.tree, queryFn: fetchCategoryTree });
  const brands = useQuery({ queryKey: brandKeys.options, queryFn: () => fetchBrandOptions() });

  const table = useServerTable({
    queryKey: (params) => stockKeys.levels({ ...params, working: working.locationId }),
    fetcher: (params) =>
      fetchStockLevels({
        ...params,
        filters: {
          ...params.filters,
          locationId: resolveLocationFilter(params.filters.location, working.locationId),
          categoryIds: params.filters.category
            ? categoryWithDescendants(tree.data, params.filters.category)
            : undefined,
        },
      }),
    defaultSort: DEFAULT_SORT,
    filterKeys: ['location', 'category', 'brand', 'status'],
    enabled: !!tree.data && !working.isPending,
  });

  const locationId = resolveLocationFilter(table.filters.location, working.locationId);
  const showLocation = !locationId;
  const canSeeCost = can('products.view_cost');

  const historyUrl = (row) =>
    `${paths.dashboard.inventory.movements}?variant=${row.variant_id}&location=${row.location_id}`;

  const filterDefs = [
    locationFilterDef({ locations: working.locations, working: working.location }),
    {
      key: 'category',
      label: t('Category'),
      allLabel: t('All categories'),
      minWidth: 170,
      options: (tree.data ?? []).map((c) => ({ value: c.id, label: c.name, depth: c.depth })),
    },
    {
      key: 'brand',
      label: t('Brand'),
      allLabel: t('All brands'),
      options: (brands.data ?? []).map((b) => ({ value: b.id, label: b.name })),
    },
    {
      key: 'status',
      label: t('Stock'),
      allLabel: t('Any stock'),
      minWidth: 170,
      options: [
        { value: 'reorder', label: t('Low (at reorder point)') },
        ...Object.entries(STOCK_STATUSES).map(([value, s]) => ({ value, label: t(s.label) })),
      ],
    },
  ];

  const columns = [
    {
      field: 'label',
      headerName: t('Item'),
      flex: 1.6,
      minWidth: 240,
      renderCell: ({ row }) => (
        <Box sx={{ minWidth: 0, py: 1 }}>
          <Typography variant="subtitle2" noWrap>
            {row.label}
            {!row.is_active && (
              <Label variant="soft" sx={{ ml: 1 }}>
                {t('Hidden')}
              </Label>
            )}
          </Typography>
          <Typography variant="caption" noWrap sx={{ color: 'text.secondary', display: 'block' }}>
            {[row.sku, row.category_name, row.brand_name].filter(Boolean).join(' · ') || '—'}
          </Typography>
        </Box>
      ),
    },
    ...(showLocation
      ? [{ field: 'location_name', headerName: t('Location'), flex: 0.8, minWidth: 140 }]
      : []),
    {
      field: 'on_hand',
      headerName: t('On hand'),
      width: 110,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => (
        <Typography
          variant="subtitle2"
          sx={{ color: Number(row.on_hand) < 0 ? 'error.main' : 'text.primary' }}
        >
          {formatQty(row.on_hand)}
        </Typography>
      ),
    },
    {
      field: 'stock_status',
      headerName: t('Status'),
      width: 130,
      sortable: false,
      renderCell: ({ row }) => (
        <Label variant="soft" color={STOCK_STATUSES[row.stock_status]?.color ?? 'default'}>
          {STOCK_STATUSES[row.stock_status]
            ? t(STOCK_STATUSES[row.stock_status].label)
            : row.stock_status}
        </Label>
      ),
    },
    {
      field: 'reorder_point',
      headerName: t('Reorder at'),
      width: 120,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) =>
        row.reorder_point === null ? (
          <Typography variant="body2" sx={{ color: 'text.disabled' }}>
            —
          </Typography>
        ) : (
          <Box sx={{ textAlign: 'right' }}>
            <Typography variant="body2">{formatQty(row.reorder_point)}</Typography>
            {row.reorder_qty !== null && (
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {t('order {{qty}}', { qty: formatQty(row.reorder_qty) })}
              </Typography>
            )}
          </Box>
        ),
    },
    ...(canSeeCost
      ? [
          {
            field: 'stock_value',
            headerName: t('Value'),
            width: 120,
            align: 'right',
            headerAlign: 'right',
            valueGetter: (value) => format(value),
          },
        ]
      : []),
    {
      field: 'last_movement_at',
      headerName: t('Last change'),
      width: 140,
      valueGetter: (value) => (value ? fFromNow(value) : t('Never')),
    },
    {
      field: 'actions',
      type: 'actions',
      width: 60,
      getActions: ({ row }) =>
        [
          <GridActionsCellItem
            key="history"
            showInMenu
            icon={<Iconify icon="solar:clock-circle-bold" />}
            label={t('Movement history')}
            onClick={() => router.push(historyUrl(row))}
          />,
          can('stock.adjust') && (
            <GridActionsCellItem
              key="adjust"
              showInMenu
              icon={<Iconify icon="solar:pen-bold" />}
              label={t('Adjust stock')}
              onClick={() =>
                router.push(
                  `${paths.dashboard.inventory.newAdjustment}?location=${row.location_id}&variant=${row.variant_id}`
                )
              }
            />
          ),
          can('stock.transfer') && (
            <GridActionsCellItem
              key="transfer"
              showInMenu
              icon={<Iconify icon="solar:transfer-horizontal-bold-duotone" />}
              label={t('Transfer')}
              onClick={() =>
                router.push(
                  `${paths.dashboard.inventory.newTransfer}?from=${row.location_id}&variant=${row.variant_id}`
                )
              }
            />
          ),
          canAny(['stock.adjust', 'purchasing.manage']) && (
            <GridActionsCellItem
              key="reorder"
              showInMenu
              icon={<Iconify icon="solar:bell-bing-bold" />}
              label={t('Reorder level')}
              onClick={() => setReorderOf(row)}
            />
          ),
        ].filter(Boolean),
    },
  ];

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('Inventory')}
        links={[{ name: t('Dashboard'), href: paths.dashboard.root }, { name: t('Stock') }]}
        action={
          <Box sx={{ gap: 1, display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {can('stock.count') && (
              <Button
                variant="outlined"
                startIcon={<Iconify icon="solar:list-bold" />}
                onClick={() => setStartingCount(true)}
              >
                {t('Start count')}
              </Button>
            )}
            {can('stock.transfer') && (
              <Button
                variant="outlined"
                startIcon={<Iconify icon="solar:transfer-horizontal-bold-duotone" />}
                onClick={() => router.push(paths.dashboard.inventory.newTransfer)}
              >
                {t('New transfer')}
              </Button>
            )}
            {can('stock.adjust') && (
              <Button
                variant="contained"
                startIcon={<Iconify icon="mingcute:add-line" />}
                onClick={() => router.push(paths.dashboard.inventory.newAdjustment)}
              >
                {t('Adjust stock')}
              </Button>
            )}
          </Box>
        }
        sx={{ mb: 3 }}
      />

      <InventoryTabs sx={{ mb: 3 }} />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search name, SKU or barcode…')}
          filters={filterDefs}
        />
        <ListFiltersResult table={table} filters={filterDefs} />

        {(table.error || tree.error) && (
          <Alert severity="error" sx={{ mx: 2.5, mb: 2 }}>
            {getErrorMessage(table.error ?? tree.error)}
          </Alert>
        )}

        {!working.isPending && !working.location && (
          <Alert severity="info" sx={{ mx: 2.5, mb: 2 }}>
            {t('You don’t work at any active location yet, so there’s no stock to show.')}
          </Alert>
        )}

        <DataGrid
          {...table.gridProps}
          loading={table.gridProps.loading || tree.isPending || working.isPending}
          columns={columns}
          autoHeight
          getRowHeight={() => 'auto'}
          disableRowSelectionOnClick
          disableColumnMenu
          onRowClick={({ row }) => router.push(historyUrl(row))}
          localeText={{
            ...gridLocaleText(),
            noRowsLabel:
              table.params.q || Object.keys(table.filters).length
                ? t('Nothing matches these filters')
                : t('No stocked products yet. Products that track stock show up here.'),
          }}
          sx={{
            border: 0,
            '& .MuiDataGrid-row': { cursor: 'pointer' },
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 56 },
          }}
        />
      </Card>

      <ReorderDialog row={reorderOf} onClose={() => setReorderOf(null)} />
      <StartCountDialog open={startingCount} onClose={() => setStartingCount(false)} />
    </DashboardContent>
  );
}
