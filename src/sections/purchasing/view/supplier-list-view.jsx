import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { DataGrid, GridActionsCellItem } from '@mui/x-data-grid';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { DashboardContent } from 'src/layouts/dashboard';
import { useCurrencies, useServerTable } from 'src/hooks';
import { useTranslate, gridLocaleText } from 'src/locales';
import {
  purchasingKeys,
  deleteSupplier,
  fetchSuppliers,
  restoreSupplier,
  getErrorMessage,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { usePermissions } from 'src/auth/hooks';

import { SupplierDialog } from '../supplier-dialog';
import { PurchasingTabs } from '../purchasing-tabs';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'name', direction: 'asc' };

export function SupplierListView() {
  const { t } = useTranslate('purchasing');
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { currencies } = useCurrencies();

  const [editing, setEditing] = useState(null); // null | 'new' | supplier
  const [deleting, setDeleting] = useState(null);

  const table = useServerTable({
    queryKey: purchasingKeys.suppliers,
    fetcher: fetchSuppliers,
    defaultSort: DEFAULT_SORT,
    filterKeys: ['status', 'currency'],
  });

  const changed = (message) => {
    queryClient.invalidateQueries({ queryKey: purchasingKeys.all });
    toast.success(message);
  };

  const remove = useMutation({
    mutationFn: (s) => deleteSupplier(s.id),
    onSuccess: (_d, s) => {
      changed(t('{{name}} deleted', { name: s.name }));
      setDeleting(null);
    },
  });
  const restore = useMutation({
    mutationFn: (s) => restoreSupplier(s.id),
    onSuccess: (_d, s) => changed(t('{{name}} restored', { name: s.name })),
  });

  const filterDefs = [
    {
      key: 'status',
      label: t('Status'),
      allLabel: t('Not deleted'),
      options: [
        { value: 'active', label: t('Active') },
        { value: 'inactive', label: t('Inactive') },
        ...(can('purchasing.delete') ? [{ value: 'deleted', label: t('Deleted') }] : []),
      ],
    },
    {
      key: 'currency',
      label: t('Currency'),
      allLabel: t('Any currency'),
      minWidth: 140,
      options: currencies.map((c) => ({ value: c.code, label: c.code })),
    },
  ];

  const columns = [
    {
      field: 'name',
      headerName: t('Supplier'),
      flex: 1.4,
      minWidth: 220,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" noWrap>
            {row.name}
          </Typography>
          <Typography variant="caption" noWrap sx={{ color: 'text.secondary', display: 'block' }}>
            {[row.contact_name, row.phone, row.email].filter(Boolean).join(' · ') || '—'}
          </Typography>
        </Box>
      ),
    },
    { field: 'currency', headerName: t('Currency'), width: 100 },
    {
      field: 'payment_terms',
      headerName: t('Terms'),
      flex: 0.8,
      minWidth: 120,
      sortable: false,
      valueGetter: (value) => value ?? '—',
    },
    {
      field: 'product_count',
      headerName: t('Items'),
      width: 90,
      align: 'right',
      headerAlign: 'right',
    },
    {
      field: 'open_orders',
      headerName: t('Open orders'),
      width: 120,
      align: 'right',
      headerAlign: 'right',
    },
    {
      field: 'is_active',
      headerName: t('Status'),
      width: 110,
      sortable: false,
      renderCell: ({ row }) =>
        row.deleted_at ? (
          <Label variant="soft" color="error">
            {t('Deleted')}
          </Label>
        ) : (
          <Label variant="soft" color={row.is_active ? 'success' : 'default'}>
            {row.is_active ? t('Active') : t('Inactive')}
          </Label>
        ),
    },
    {
      field: 'actions',
      type: 'actions',
      width: 60,
      getActions: ({ row }) =>
        [
          !row.deleted_at && can('purchasing.manage') && (
            <GridActionsCellItem
              key="edit"
              showInMenu
              icon={<Iconify icon="solar:pen-bold" />}
              label={t('Edit')}
              onClick={() => setEditing(row)}
            />
          ),
          !row.deleted_at && can('purchasing.manage') && (
            <GridActionsCellItem
              key="order"
              showInMenu
              icon={<Iconify icon="solar:cart-plus-bold" />}
              label={t('New purchase order')}
              onClick={() =>
                router.push(`${paths.dashboard.purchasing.newOrder}?supplier=${row.id}`)
              }
            />
          ),
          can('purchasing.delete') && !row.deleted_at && (
            <GridActionsCellItem
              key="delete"
              showInMenu
              icon={<Iconify icon="solar:trash-bin-trash-bold" />}
              label={t('Delete')}
              sx={{ color: 'error.main' }}
              onClick={() => setDeleting(row)}
            />
          ),
          can('purchasing.delete') && row.deleted_at && (
            <GridActionsCellItem
              key="restore"
              showInMenu
              icon={<Iconify icon="solar:restart-bold" />}
              label={t('Restore')}
              onClick={() => restore.mutate(row)}
            />
          ),
        ].filter(Boolean),
    },
  ];

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('Purchasing')}
        links={[{ name: t('Dashboard'), href: paths.dashboard.root }, { name: t('Suppliers') }]}
        action={
          can('purchasing.manage') && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setEditing('new')}
            >
              {t('Add supplier')}
            </Button>
          )
        }
        sx={{ mb: 3 }}
      />

      <PurchasingTabs sx={{ mb: 3 }} />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search name, contact, phone or email…')}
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
          columns={columns}
          autoHeight
          getRowHeight={() => 'auto'}
          disableRowSelectionOnClick
          disableColumnMenu
          onRowClick={({ row }) =>
            !row.deleted_at && router.push(paths.dashboard.purchasing.supplier(row.id))
          }
          localeText={{
            ...gridLocaleText(),
            noRowsLabel:
              table.params.q || Object.keys(table.filters).length
                ? t('Nothing matches these filters')
                : t('No suppliers yet'),
          }}
          sx={{
            border: 0,
            '& .MuiDataGrid-row': { cursor: 'pointer' },
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 56 },
          }}
        />
      </Card>

      {editing && (
        <SupplierDialog
          supplier={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(id) =>
            editing === 'new' && router.push(paths.dashboard.purchasing.supplier(id))
          }
        />
      )}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={t('Delete {{name}}?', { name: deleting?.name })}
        content={t(
          'Its past orders, receipts and returns stay. It can be restored from the Deleted filter.'
        )}
        action={
          <Button
            variant="contained"
            color="error"
            loading={remove.isPending}
            onClick={() => remove.mutate(deleting)}
          >
            {t('Delete')}
          </Button>
        }
      />
    </DashboardContent>
  );
}
