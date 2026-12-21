import * as z from 'zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import { DataGrid, GridActionsCellItem } from '@mui/x-data-grid';

import { paths } from 'src/routes/paths';

import { fDate } from 'src/utils/format-time';

import { useServerTable } from 'src/hooks';
import { DashboardContent } from 'src/layouts/dashboard';
import { tKey, useTranslate, gridLocaleText } from 'src/locales';
import {
  brandKeys,
  createBrand,
  deleteBrand,
  fetchBrands,
  updateBrand,
  getErrorMessage,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { Form, Field } from 'src/components/hook-form';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { HistoryDialog } from 'src/components/record-history';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { usePermissions } from 'src/auth/hooks';

import { CatalogTabs } from '../catalog-tabs';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'name', direction: 'asc' };

const STATUS_OPTIONS = [
  { value: 'active', label: tKey('Active') },
  { value: 'inactive', label: tKey('Hidden') },
];

export function BrandsView() {
  const { t } = useTranslate('catalog');
  const queryClient = useQueryClient();
  const { can } = usePermissions();

  const [editing, setEditing] = useState(null); // null | 'new' | brand
  const [deleting, setDeleting] = useState(null);
  const [historyOf, setHistoryOf] = useState(null);

  const table = useServerTable({
    queryKey: brandKeys.list,
    fetcher: fetchBrands,
    defaultSort: DEFAULT_SORT,
    filterKeys: ['status'],
  });

  const remove = useMutation({
    mutationFn: (brand) => deleteBrand(brand.id),
    onSuccess: (_d, brand) => {
      queryClient.invalidateQueries({ queryKey: brandKeys.all });
      toast.success(t('{{name}} deleted', { name: brand.name }));
      setDeleting(null);
    },
  });

  const filters = [
    {
      key: 'status',
      label: t('Status'),
      allLabel: t('Any status'),
      options: STATUS_OPTIONS.map((o) => ({ ...o, label: t(o.label) })),
    },
  ];

  const columns = [
    { field: 'name', headerName: t('Name'), flex: 1, minWidth: 200 },
    {
      field: 'is_active',
      headerName: t('Status'),
      width: 120,
      sortable: false,
      renderCell: ({ row }) => (
        <Label variant="soft" color={row.is_active ? 'success' : 'default'}>
          {row.is_active ? t('Active') : t('Hidden')}
        </Label>
      ),
    },
    {
      field: 'created_at',
      headerName: t('Added'),
      width: 140,
      valueFormatter: (value) => fDate(value),
    },
    {
      field: 'actions',
      type: 'actions',
      width: 60,
      getActions: ({ row }) =>
        [
          can('products.manage') && (
            <GridActionsCellItem
              key="edit"
              showInMenu
              icon={<Iconify icon="solar:pen-bold" />}
              label={t('Edit')}
              onClick={() => setEditing(row)}
            />
          ),
          can('audit.view') && (
            <GridActionsCellItem
              key="history"
              showInMenu
              icon={<Iconify icon="solar:clock-circle-bold" />}
              label={t('History')}
              onClick={() => setHistoryOf(row)}
            />
          ),
          can('products.delete') && (
            <GridActionsCellItem
              key="delete"
              showInMenu
              icon={<Iconify icon="solar:trash-bin-trash-bold" />}
              label={t('Delete')}
              sx={{ color: 'error.main' }}
              onClick={() => setDeleting(row)}
            />
          ),
        ].filter(Boolean),
    },
  ];

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('Catalog')}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Products'), href: paths.dashboard.products.root },
          { name: t('Brands') },
        ]}
        action={
          can('products.manage') && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setEditing('new')}
            >
              {t('Add brand')}
            </Button>
          )
        }
        sx={{ mb: 3 }}
      />

      <CatalogTabs sx={{ mb: 3 }} />

      <Card>
        <ListFilters table={table} searchPlaceholder={t('Search brands…')} filters={filters} />
        <ListFiltersResult table={table} filters={filters} searchLabel={t('Search')} />

        {table.error && (
          <Alert severity="error" sx={{ mx: 2.5, mb: 2 }}>
            {getErrorMessage(table.error)}
          </Alert>
        )}

        <DataGrid
          {...table.gridProps}
          columns={columns}
          autoHeight
          disableRowSelectionOnClick
          disableColumnMenu
          onRowDoubleClick={({ row }) => can('products.manage') && setEditing(row)}
          localeText={{
            ...gridLocaleText(),
            noRowsLabel: table.params.q ? t('No brands match your search') : t('No brands yet'),
          }}
          sx={{ border: 0 }}
        />
      </Card>

      {editing && (
        <BrandDialog brand={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}

      <HistoryDialog
        open={!!historyOf}
        onClose={() => setHistoryOf(null)}
        title={t('History · {{name}}', { name: historyOf?.name ?? '' })}
        table="brands"
        id={historyOf?.id}
        fieldLabels={{ name: t('Name'), is_active: t('Active') }}
      />

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={t('Delete {{name}}?', { name: deleting?.name })}
        content={t('Only brands no product uses can be deleted. An admin can restore it.')}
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

// ----------------------------------------------------------------------

const brandSchema = (t) =>
  z.object({
    name: z
      .string()
      .trim()
      .min(1, { error: t('Name is required') })
      .max(80),
    is_active: z.boolean(),
  });

function BrandDialog({ brand, onClose }) {
  const { t } = useTranslate('catalog');
  const queryClient = useQueryClient();
  const isNew = !brand;

  const methods = useForm({
    resolver: zodResolver(brandSchema(t)),
    defaultValues: { name: brand?.name ?? '', is_active: brand?.is_active ?? true },
  });

  const save = useMutation({
    mutationFn: (values) =>
      isNew ? createBrand(values) : updateBrand({ id: brand.id, ...values }),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: brandKeys.all });
      toast.success(
        isNew
          ? t('{{name}} added', { name: saved.name })
          : t('{{name}} saved', { name: saved.name })
      );
      onClose();
    },
  });

  const onSubmit = methods.handleSubmit((values) => save.mutateAsync(values).catch(() => {}));

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <Form methods={methods} onSubmit={onSubmit}>
        <DialogTitle>
          {isNew ? t('Add brand') : t('Edit {{name}}', { name: brand.name })}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <Field.Text name="name" label={t('Name')} autoFocus />
            <Field.Switch name="is_active" label={t('Active')} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button type="submit" variant="contained" loading={methods.formState.isSubmitting}>
            {isNew ? t('Add') : t('Save')}
          </Button>
        </DialogActions>
      </Form>
    </Dialog>
  );
}
