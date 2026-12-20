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

const FILTERS = [
  {
    key: 'status',
    label: 'Status',
    allLabel: 'Any status',
    options: [
      { value: 'active', label: 'Active' },
      { value: 'inactive', label: 'Hidden' },
    ],
  },
];

export function BrandsView() {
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
      toast.success(`${brand.name} deleted`);
      setDeleting(null);
    },
  });

  const columns = [
    { field: 'name', headerName: 'Name', flex: 1, minWidth: 200 },
    {
      field: 'is_active',
      headerName: 'Status',
      width: 120,
      sortable: false,
      renderCell: ({ row }) => (
        <Label variant="soft" color={row.is_active ? 'success' : 'default'}>
          {row.is_active ? 'Active' : 'Hidden'}
        </Label>
      ),
    },
    {
      field: 'created_at',
      headerName: 'Added',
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
              label="Edit"
              onClick={() => setEditing(row)}
            />
          ),
          can('audit.view') && (
            <GridActionsCellItem
              key="history"
              showInMenu
              icon={<Iconify icon="solar:clock-circle-bold" />}
              label="History"
              onClick={() => setHistoryOf(row)}
            />
          ),
          can('products.delete') && (
            <GridActionsCellItem
              key="delete"
              showInMenu
              icon={<Iconify icon="solar:trash-bin-trash-bold" />}
              label="Delete"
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
        heading="Catalog"
        links={[
          { name: 'Dashboard', href: paths.dashboard.root },
          { name: 'Products', href: paths.dashboard.products.root },
          { name: 'Brands' },
        ]}
        action={
          can('products.manage') && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setEditing('new')}
            >
              Add brand
            </Button>
          )
        }
        sx={{ mb: 3 }}
      />

      <CatalogTabs sx={{ mb: 3 }} />

      <Card>
        <ListFilters table={table} searchPlaceholder="Search brands…" filters={FILTERS} />
        <ListFiltersResult table={table} filters={FILTERS} />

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
            noRowsLabel: table.params.q ? 'No brands match your search' : 'No brands yet',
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
        title={`History · ${historyOf?.name ?? ''}`}
        table="brands"
        id={historyOf?.id}
        fieldLabels={{ is_active: 'Active' }}
      />

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        content="Only brands no product uses can be deleted. An admin can restore it."
        action={
          <Button
            variant="contained"
            color="error"
            loading={remove.isPending}
            onClick={() => remove.mutate(deleting)}
          >
            Delete
          </Button>
        }
      />
    </DashboardContent>
  );
}

// ----------------------------------------------------------------------

const BrandSchema = z.object({
  name: z.string().trim().min(1, { error: 'Name is required' }).max(80),
  is_active: z.boolean(),
});

function BrandDialog({ brand, onClose }) {
  const queryClient = useQueryClient();
  const isNew = !brand;

  const methods = useForm({
    resolver: zodResolver(BrandSchema),
    defaultValues: { name: brand?.name ?? '', is_active: brand?.is_active ?? true },
  });

  const save = useMutation({
    mutationFn: (values) =>
      isNew ? createBrand(values) : updateBrand({ id: brand.id, ...values }),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: brandKeys.all });
      toast.success(isNew ? `${saved.name} added` : `${saved.name} saved`);
      onClose();
    },
  });

  const onSubmit = methods.handleSubmit((values) => save.mutateAsync(values).catch(() => {}));

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <Form methods={methods} onSubmit={onSubmit}>
        <DialogTitle>{isNew ? 'Add brand' : `Edit ${brand.name}`}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <Field.Text name="name" label="Name" autoFocus />
            <Field.Switch name="is_active" label="Active" />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" loading={methods.formState.isSubmitting}>
            {isNew ? 'Add' : 'Save'}
          </Button>
        </DialogActions>
      </Form>
    </Dialog>
  );
}
