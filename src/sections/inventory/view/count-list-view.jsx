import { useState } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { DataGrid } from '@mui/x-data-grid';
import Typography from '@mui/material/Typography';
import LinearProgress from '@mui/material/LinearProgress';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { fDate, fDateTime } from 'src/utils/format-time';

import { DashboardContent } from 'src/layouts/dashboard';
import { useTranslate, gridLocaleText } from 'src/locales';
import { useServerTable, useWorkingLocation } from 'src/hooks';
import { stockKeys, COUNT_STATUSES, getErrorMessage, fetchStockCounts } from 'src/api';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { usePermissions } from 'src/auth/hooks';

import { InventoryTabs } from '../inventory-tabs';
import { StartCountDialog } from '../start-count-dialog';
import { formatQty, countProgress, locationFilterDef, resolveLocationFilter } from '../stock-utils';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'created_at', direction: 'desc' };

export function CountListView() {
  const { t } = useTranslate('inventory');
  const router = useRouter();
  const { can } = usePermissions();
  const working = useWorkingLocation();

  const [starting, setStarting] = useState(false);

  const table = useServerTable({
    queryKey: (params) => stockKeys.counts({ ...params, working: working.locationId }),
    fetcher: (params) =>
      fetchStockCounts({
        ...params,
        filters: {
          ...params.filters,
          locationId: resolveLocationFilter(params.filters.location, working.locationId),
        },
      }),
    defaultSort: DEFAULT_SORT,
    filterKeys: ['location', 'status'],
    enabled: !working.isPending,
  });

  const locationId = resolveLocationFilter(table.filters.location, working.locationId);

  const filterDefs = [
    locationFilterDef({ locations: working.locations, working: working.location }),
    {
      key: 'status',
      label: t('Status'),
      allLabel: t('Any status'),
      options: Object.entries(COUNT_STATUSES).map(([value, s]) => ({ value, label: t(s.label) })),
    },
  ];

  const columns = [
    {
      field: 'number',
      headerName: t('Number'),
      width: 160,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1 }}>
          <Typography variant="subtitle2">{row.number}</Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {fDate(row.created_at)}
          </Typography>
        </Box>
      ),
    },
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
      field: 'scope',
      headerName: t('Count'),
      flex: 1,
      minWidth: 180,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, minWidth: 0 }}>
          <Typography variant="body2">
            {row.scope === 'full'
              ? t('Full count')
              : row.category_name
                ? t('Partial: {{category}}', { category: row.category_name })
                : t('Partial')}
            {row.blind && (
              <Label variant="soft" sx={{ ml: 1 }}>
                {t('Blind')}
              </Label>
            )}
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
      field: 'status',
      headerName: t('Status'),
      width: 120,
      sortable: false,
      renderCell: ({ row }) => (
        <Label variant="soft" color={COUNT_STATUSES[row.status]?.color}>
          {COUNT_STATUSES[row.status] ? t(COUNT_STATUSES[row.status].label) : row.status}
        </Label>
      ),
    },
    {
      field: 'progress',
      headerName: t('Counted'),
      width: 160,
      sortable: false,
      renderCell: ({ row }) => {
        const p = countProgress(row);
        return (
          <Box sx={{ width: 1 }}>
            <Typography variant="caption">
              {p.counted} / {p.total}
            </Typography>
            <LinearProgress variant="determinate" value={p.percent} sx={{ mt: 0.5 }} />
          </Box>
        );
      },
    },
    {
      field: 'posted_at',
      headerName: t('Result'),
      width: 190,
      renderCell: ({ row }) =>
        row.status === 'posted' ? (
          <Box sx={{ py: 1 }}>
            <Typography variant="body2">
              {row.corrections
                ? t('{{count}} corrections', { count: row.corrections })
                : t('No differences')}
            </Typography>
            {row.corrections > 0 && (
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                +{formatQty(row.units_added)} / −{formatQty(row.units_removed)} ·{' '}
                {fDateTime(row.posted_at)}
              </Typography>
            )}
          </Box>
        ) : (
          '—'
        ),
    },
    {
      field: 'created_by_name',
      headerName: t('Started by'),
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
          { name: t('Counts') },
        ]}
        action={
          can('stock.count') && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setStarting(true)}
            >
              {t('Start count')}
            </Button>
          )
        }
        sx={{ mb: 3 }}
      />

      <InventoryTabs sx={{ mb: 3 }} />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search number or note…')}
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
          onRowClick={({ row }) => router.push(paths.dashboard.inventory.count(row.id))}
          localeText={{ ...gridLocaleText(), noRowsLabel: t('No stock counts yet') }}
          sx={{
            border: 0,
            '& .MuiDataGrid-row': { cursor: 'pointer' },
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 56 },
          }}
        />
      </Card>

      <StartCountDialog open={starting} onClose={() => setStarting(false)} />
    </DashboardContent>
  );
}
