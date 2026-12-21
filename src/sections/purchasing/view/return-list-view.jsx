import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import { DataGrid } from '@mui/x-data-grid';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { fDateTime } from 'src/utils/format-time';

import { DashboardContent } from 'src/layouts/dashboard';
import { useTranslate, gridLocaleText } from 'src/locales';
import { useCurrencies, useServerTable, useWorkingLocation } from 'src/hooks';
import {
  RETURN_REASONS,
  purchasingKeys,
  getErrorMessage,
  fetchPurchaseReturns,
  fetchSupplierOptions,
  fetchPurchaseReturnItems,
} from 'src/api';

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

export function ReturnListView() {
  const { t } = useTranslate('purchasing');
  const router = useRouter();
  const { can } = usePermissions();
  const { format } = useCurrencies();
  const working = useWorkingLocation();

  const suppliers = useQuery({
    queryKey: purchasingKeys.supplierOptions,
    queryFn: fetchSupplierOptions,
  });

  const table = useServerTable({
    queryKey: (params) => purchasingKeys.returns({ ...params, working: working.locationId }),
    fetcher: (params) =>
      fetchPurchaseReturns({
        ...params,
        filters: {
          ...params.filters,
          locationId: resolveLocationFilter(params.filters.location, working.locationId),
        },
      }),
    defaultSort: DEFAULT_SORT,
    filterKeys: ['location', 'supplier', 'reason'],
    enabled: !working.isPending,
  });

  // ?open=<id> shows one return
  const [searchParams, setSearchParams] = useSearchParams();
  const openId = searchParams.get('open');
  const setOpenId = (value) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set('open', value);
        else next.delete('open');
        return next;
      },
      { replace: true }
    );
  const opened = table.rows.find((r) => r.id === openId) ?? null;

  const locationId = resolveLocationFilter(table.filters.location, working.locationId);

  const filterDefs = [
    locationFilterDef({ locations: working.locations, working: working.location }),
    {
      key: 'supplier',
      label: t('Supplier'),
      allLabel: t('All suppliers'),
      minWidth: 180,
      options: (suppliers.data ?? []).map((s) => ({ value: s.id, label: s.name })),
    },
    {
      key: 'reason',
      label: t('Reason'),
      allLabel: t('Any reason'),
      options: Object.entries(RETURN_REASONS).map(([value, label]) => ({ value, label: t(label) })),
    },
  ];

  const columns = [
    { field: 'number', headerName: t('Number'), width: 150 },
    { field: 'created_at', headerName: t('When'), width: 170, valueGetter: (v) => fDateTime(v) },
    { field: 'supplier_name', headerName: t('Supplier'), flex: 1, minWidth: 160 },
    ...(locationId
      ? []
      : [
          {
            field: 'location_name',
            headerName: t('From'),
            flex: 0.7,
            minWidth: 120,
            sortable: false,
          },
        ]),
    {
      field: 'reason',
      headerName: t('Reason'),
      flex: 1,
      minWidth: 160,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, minWidth: 0 }}>
          <Typography variant="body2">
            {RETURN_REASONS[row.reason] ? t(RETURN_REASONS[row.reason]) : row.reason}
          </Typography>
          {(row.note || row.purchase_order_number) && (
            <Typography variant="caption" noWrap sx={{ color: 'text.secondary', display: 'block' }}>
              {[row.purchase_order_number, row.note].filter(Boolean).join(' · ')}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      field: 'quantity',
      headerName: t('Units'),
      width: 90,
      align: 'right',
      headerAlign: 'right',
      sortable: false,
      valueGetter: (v) => formatQty(v),
    },
    {
      field: 'total',
      headerName: t('Value'),
      width: 140,
      align: 'right',
      headerAlign: 'right',
      sortable: false,
      valueGetter: (v, row) => (v === null ? '—' : format(v, row.currency)),
    },
    {
      field: 'staff_name',
      headerName: t('By'),
      width: 140,
      sortable: false,
      valueGetter: (v) => v ?? '—',
    },
  ];

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('Purchasing')}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Returns to suppliers') },
        ]}
        action={
          can('purchasing.manage') && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => router.push(paths.dashboard.purchasing.newReturn)}
            >
              {t('New return')}
            </Button>
          )
        }
        sx={{ mb: 3 }}
      />

      <PurchasingTabs sx={{ mb: 3 }} />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search number, supplier or note…')}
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
          localeText={{ ...gridLocaleText(), noRowsLabel: t('No returns to suppliers') }}
          sx={{
            border: 0,
            '& .MuiDataGrid-row': { cursor: 'pointer' },
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 52 },
          }}
        />
      </Card>

      <ReturnDialog ret={opened} onClose={() => setOpenId(null)} format={format} />
    </DashboardContent>
  );
}

// ----------------------------------------------------------------------

function ReturnDialog({ ret, onClose, format }) {
  const { t } = useTranslate('purchasing');
  const lines = useQuery({
    queryKey: purchasingKeys.returnItems(ret?.id),
    queryFn: () => fetchPurchaseReturnItems(ret.id),
    enabled: !!ret,
  });
  const showCosts = (lines.data ?? []).some((l) => l.unit_cost !== null);

  return (
    <Dialog open={!!ret} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t('Return {{number}}', { number: ret?.number })}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
          {ret &&
            [
              ret.supplier_name,
              t('from {{location}}', { location: ret.location_name }),
              fDateTime(ret.created_at),
            ].join(' · ')}
          {ret?.purchase_order_number ? ` · ${ret.purchase_order_number}` : ''}
        </Typography>
        <Typography variant="body2" sx={{ mb: 2 }}>
          <strong>
            {RETURN_REASONS[ret?.reason] ? t(RETURN_REASONS[ret.reason]) : ret?.reason}
          </strong>
          {ret?.note ? `: ${ret.note}` : ''}
        </Typography>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>{t('Item')}</TableCell>
              <TableCell align="right">{t('Qty')}</TableCell>
              {showCosts && <TableCell align="right">{t('Unit cost')}</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>
            {(lines.data ?? []).map((l) => (
              <TableRow key={l.id}>
                <TableCell>{l.label}</TableCell>
                <TableCell align="right">{formatQty(l.quantity)}</TableCell>
                {showCosts && (
                  <TableCell align="right">{format(l.unit_cost, ret?.currency)}</TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" color="inherit" onClick={onClose}>
          {t('Close')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
