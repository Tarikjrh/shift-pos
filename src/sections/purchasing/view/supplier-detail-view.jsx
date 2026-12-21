import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Switch from '@mui/material/Switch';
import Tooltip from '@mui/material/Tooltip';
import Skeleton from '@mui/material/Skeleton';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import { DataGrid, GridActionsCellItem } from '@mui/x-data-grid';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { fDate } from 'src/utils/format-time';

import { DashboardContent } from 'src/layouts/dashboard';
import { useCurrencies, useServerTable } from 'src/hooks';
import { useTranslate, gridLocaleText } from 'src/locales';
import {
  fetchSupplier,
  purchasingKeys,
  getErrorMessage,
  addSupplierVariant,
  fetchSupplierVariants,
  removeSupplierVariant,
  updateSupplierVariant,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ListFilters } from 'src/components/list-filters';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { VariantPicker } from 'src/sections/inventory/variant-picker';
import { parseQty, formatQty } from 'src/sections/inventory/stock-utils';

import { usePermissions } from 'src/auth/hooks';

import { SupplierDialog } from '../supplier-dialog';
import { PurchasingTabs } from '../purchasing-tabs';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'label', direction: 'asc' };

export function SupplierDetailView({ id }) {
  const { t } = useTranslate('purchasing');
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { format } = useCurrencies();

  const [editingSupplier, setEditingSupplier] = useState(false);
  const [editingItem, setEditingItem] = useState(null);

  const supplier = useQuery({
    queryKey: purchasingKeys.supplier(id),
    queryFn: () => fetchSupplier(id),
  });

  const table = useServerTable({
    queryKey: (params) => purchasingKeys.supplierVariants({ ...params, supplierId: id }),
    fetcher: (params) => fetchSupplierVariants({ ...params, filters: { supplierId: id } }),
    defaultSort: DEFAULT_SORT,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: purchasingKeys.all });
  const canManage = can('purchasing.manage');

  const add = useMutation({
    mutationFn: (option) => addSupplierVariant({ supplierId: id, variantId: option.variant_id }),
    onSuccess: (_d, option) => {
      refresh();
      toast.success(t('{{name}} added', { name: option.label }));
    },
  });
  const setPreferred = useMutation({
    mutationFn: ({ row, value }) => updateSupplierVariant({ id: row.id, is_preferred: value }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (row) => removeSupplierVariant(row.id),
    onSuccess: (_d, row) => {
      refresh();
      toast.success(t('{{name}} removed from this supplier', { name: row.label }));
    },
  });

  if (supplier.isPending) {
    return (
      <DashboardContent>
        <Skeleton height={320} />
      </DashboardContent>
    );
  }
  if (!supplier.data) {
    return (
      <DashboardContent>
        <Alert severity={supplier.error ? 'error' : 'warning'}>
          {supplier.error ? getErrorMessage(supplier.error) : t('This supplier doesn’t exist.')}
        </Alert>
      </DashboardContent>
    );
  }

  const s = supplier.data;

  const columns = [
    {
      field: 'label',
      headerName: t('Item'),
      flex: 1.4,
      minWidth: 220,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" noWrap>
            {row.label}
          </Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {row.sku ?? t('No SKU')}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'supplier_sku',
      headerName: t('Their SKU'),
      width: 140,
      sortable: false,
      valueGetter: (value) => value ?? '—',
    },
    {
      field: 'pack_size',
      headerName: t('Pack of'),
      width: 90,
      align: 'right',
      headerAlign: 'right',
      sortable: false,
      valueGetter: (value) => formatQty(value),
    },
    {
      field: 'last_cost',
      headerName: t('Last cost'),
      width: 140,
      align: 'right',
      headerAlign: 'right',
      sortable: false,
      valueGetter: (value, row) => (value === null ? '—' : format(value, row.last_cost_currency)),
    },
    {
      field: 'last_received_at',
      headerName: t('Last received'),
      width: 130,
      valueGetter: (value) => (value ? fDate(value) : '—'),
    },
    {
      field: 'is_preferred',
      headerName: t('Preferred'),
      width: 110,
      sortable: false,
      renderCell: ({ row }) => (
        <Tooltip title={t('Reorder suggestions buy this item from its preferred supplier')}>
          <span>
            <Switch
              size="small"
              checked={row.is_preferred}
              disabled={!canManage || setPreferred.isPending}
              onChange={(e) => setPreferred.mutate({ row, value: e.target.checked })}
              inputProps={{
                'aria-label': t('Preferred supplier for {{name}}', { name: row.label }),
              }}
            />
          </span>
        </Tooltip>
      ),
    },
    {
      field: 'actions',
      type: 'actions',
      width: 60,
      getActions: ({ row }) =>
        [
          canManage && (
            <GridActionsCellItem
              key="edit"
              showInMenu
              icon={<Iconify icon="solar:pen-bold" />}
              label={t('Their SKU / pack size')}
              onClick={() => setEditingItem(row)}
            />
          ),
          can('purchasing.delete') && (
            <GridActionsCellItem
              key="remove"
              showInMenu
              icon={<Iconify icon="solar:trash-bin-trash-bold" />}
              label={t('Remove from supplier')}
              sx={{ color: 'error.main' }}
              onClick={() => remove.mutate(row)}
            />
          ),
        ].filter(Boolean),
    },
  ];

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={s.name}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Suppliers'), href: paths.dashboard.purchasing.suppliers },
          { name: s.name },
        ]}
        action={
          <Box sx={{ gap: 1, display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <Button
              variant="outlined"
              onClick={() =>
                router.push(`${paths.dashboard.purchasing.root}?supplier=${id}&location=all`)
              }
            >
              {t('Orders')}
            </Button>
            {canManage && (
              <Button
                variant="outlined"
                startIcon={<Iconify icon="solar:pen-bold" />}
                onClick={() => setEditingSupplier(true)}
              >
                {t('Edit')}
              </Button>
            )}
            {canManage && s.is_active && (
              <Button
                variant="contained"
                startIcon={<Iconify icon="solar:cart-plus-bold" />}
                onClick={() => router.push(`${paths.dashboard.purchasing.newOrder}?supplier=${id}`)}
              >
                {t('New order')}
              </Button>
            )}
          </Box>
        }
        sx={{ mb: 3 }}
      />

      <PurchasingTabs sx={{ mb: 3 }} />

      <Card sx={{ p: 3, mb: 3 }}>
        <Box
          sx={{ gap: 2, display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' } }}
        >
          <Info label={t('Contact')} value={s.contact_name} />
          <Info label={t('Phone')} value={s.phone} />
          <Info label={t('Email')} value={s.email} />
          <Info label={t('Currency')} value={s.currency} />
          <Info label={t('Payment terms')} value={s.payment_terms} />
          <Box>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {t('Status')}
            </Typography>
            <Box>
              <Label variant="soft" color={s.is_active ? 'success' : 'default'}>
                {s.is_active ? t('Active') : t('Inactive')}
              </Label>
            </Box>
          </Box>
          {s.address && <Info label={t('Address')} value={s.address} />}
          {s.notes && (
            <Info label={t('Notes')} value={s.notes} sx={{ gridColumn: { md: 'span 2' } }} />
          )}
        </Box>
      </Card>

      <Card>
        <Box sx={{ px: 2.5, pt: 2.5 }}>
          <Typography variant="h6">{t('Items from this supplier')}</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t('Added when you order from them, or add them here. Costs update when you receive.')}
          </Typography>
        </Box>
        {canManage && (
          <Box sx={{ px: 2.5, pt: 2 }}>
            <VariantPicker
              placeholder={t('Add an item this supplier sells…')}
              excludeIds={table.rows.map((r) => r.variant_id)}
              onPick={(option) => add.mutate(option)}
            />
          </Box>
        )}
        <ListFilters table={table} searchPlaceholder={t('Search item, SKU or their SKU…')} />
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
          localeText={{ ...gridLocaleText(), noRowsLabel: t('No items yet') }}
          sx={{
            border: 0,
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 56 },
          }}
        />
      </Card>

      {editingSupplier && <SupplierDialog supplier={s} onClose={() => setEditingSupplier(false)} />}
      <SupplierItemDialog
        row={editingItem}
        onClose={() => setEditingItem(null)}
        onSaved={refresh}
      />
    </DashboardContent>
  );
}

// ----------------------------------------------------------------------

function Info({ label, value, sx }) {
  return (
    <Box sx={sx}>
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
        {value || '—'}
      </Typography>
    </Box>
  );
}

function SupplierItemDialog({ row, onClose, onSaved }) {
  const { t } = useTranslate('purchasing');
  const [sku, setSku] = useState('');
  const [pack, setPack] = useState('1');

  useEffect(() => {
    if (row) {
      setSku(row.supplier_sku ?? '');
      setPack(String(Number(row.pack_size)));
    }
  }, [row]);

  const packValue = parseQty(pack);
  const packError = packValue === null || packValue <= 0;

  const save = useMutation({
    mutationFn: () =>
      updateSupplierVariant({ id: row.id, supplier_sku: sku.trim() || null, pack_size: packValue }),
    onSuccess: () => {
      onSaved();
      toast.success(t('Saved'));
      onClose();
    },
  });

  return (
    <Dialog open={!!row} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{row?.label}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          <TextField
            label={t('Their SKU')}
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 64 } }}
          />
          <TextField
            label={t('Pack size')}
            value={pack}
            onChange={(e) => setPack(e.target.value)}
            error={packError}
            helperText={
              packError
                ? t('Enter more than 0')
                : t('Suggested quantities are rounded up to whole packs')
            }
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" color="inherit" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          variant="contained"
          disabled={packError}
          loading={save.isPending}
          onClick={() => save.mutate()}
        >
          {t('Save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
