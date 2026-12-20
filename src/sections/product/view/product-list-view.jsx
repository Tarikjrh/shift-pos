import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { DataGrid, GridActionsCellItem } from '@mui/x-data-grid';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { DashboardContent } from 'src/layouts/dashboard';
import { useServerTable, useBaseCurrency } from 'src/hooks';
import {
  brandKeys,
  productKeys,
  categoryKeys,
  PRODUCT_TYPES,
  deleteProduct,
  fetchProducts,
  restoreProduct,
  getErrorMessage,
  productImageUrl,
  fetchBrandOptions,
  fetchCategoryTree,
  categoryWithDescendants,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { CatalogTabs } from 'src/sections/catalog/catalog-tabs';

import { usePermissions } from 'src/auth/hooks';

import { ProductHistoryDialog } from '../product-history';
import { ProductCsvButtons } from '../product-csv-buttons';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'name', direction: 'asc' };

export function ProductListView() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { format } = useBaseCurrency();

  const [deleting, setDeleting] = useState(null);
  const [historyOf, setHistoryOf] = useState(null);

  const tree = useQuery({ queryKey: categoryKeys.tree, queryFn: fetchCategoryTree });
  const brands = useQuery({ queryKey: brandKeys.options, queryFn: () => fetchBrandOptions() });

  const table = useServerTable({
    queryKey: productKeys.list,
    // a category includes its subcategories
    fetcher: (params) =>
      fetchProducts({
        ...params,
        filters: {
          ...params.filters,
          categoryIds: params.filters.category
            ? categoryWithDescendants(tree.data, params.filters.category)
            : undefined,
        },
      }),
    defaultSort: DEFAULT_SORT,
    filterKeys: ['type', 'category', 'brand', 'status'],
    enabled: !!tree.data,
  });

  const showingDeleted = table.filters.status === 'deleted';

  const changed = (message) => {
    queryClient.invalidateQueries({ queryKey: productKeys.all });
    queryClient.invalidateQueries({ queryKey: categoryKeys.all });
    toast.success(message);
  };

  const remove = useMutation({
    mutationFn: (product) => deleteProduct(product.id),
    onSuccess: (_d, product) => {
      changed(`${product.name} deleted`);
      setDeleting(null);
    },
  });

  const restore = useMutation({
    mutationFn: (product) => restoreProduct(product.id),
    onSuccess: (_d, product) => changed(`${product.name} restored`),
  });

  const filterDefs = [
    {
      key: 'type',
      label: 'Type',
      allLabel: 'Products & services',
      minWidth: 180,
      options: Object.entries(PRODUCT_TYPES).map(([value, label]) => ({
        value,
        label: `${label}s`,
      })),
    },
    {
      key: 'category',
      label: 'Category',
      allLabel: 'All categories',
      minWidth: 180,
      options: (tree.data ?? []).map((c) => ({ value: c.id, label: c.name, depth: c.depth })),
    },
    {
      key: 'brand',
      label: 'Brand',
      allLabel: 'All brands',
      options: (brands.data ?? []).map((b) => ({ value: b.id, label: b.name })),
    },
    {
      key: 'status',
      label: 'Status',
      allLabel: 'Not deleted',
      minWidth: 140,
      options: [
        { value: 'active', label: 'Active' },
        { value: 'inactive', label: 'Hidden' },
        ...(can('products.delete') ? [{ value: 'deleted', label: 'Deleted' }] : []),
      ],
    },
  ];

  const columns = [
    {
      field: 'name',
      headerName: 'Name',
      flex: 1.6,
      minWidth: 260,
      renderCell: ({ row }) => (
        <Box sx={{ gap: 1.5, display: 'flex', alignItems: 'center', height: 1 }}>
          <Avatar
            variant="rounded"
            src={productImageUrl(row.image_path) ?? undefined}
            sx={{ width: 44, height: 44, bgcolor: 'background.neutral', color: 'text.disabled' }}
          >
            <Iconify
              icon={
                row.type === 'service'
                  ? 'solar:case-minimalistic-bold'
                  : 'solar:box-minimalistic-bold'
              }
            />
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" noWrap>
              {row.name}
            </Typography>
            <Typography variant="caption" noWrap sx={{ color: 'text.secondary', display: 'block' }}>
              {row.variant_count > 1 ? `${row.variant_count} variants` : (row.sku ?? 'No SKU')}
            </Typography>
          </Box>
        </Box>
      ),
    },
    {
      field: 'type',
      headerName: 'Type',
      width: 100,
      sortable: false,
      renderCell: ({ row }) => (
        <Label variant="soft" color={row.type === 'service' ? 'secondary' : 'info'}>
          {PRODUCT_TYPES[row.type]}
        </Label>
      ),
    },
    {
      field: 'category_name',
      headerName: 'Category',
      flex: 1,
      minWidth: 140,
      valueGetter: (value) => value ?? '—',
    },
    {
      field: 'brand_name',
      headerName: 'Brand',
      flex: 0.8,
      minWidth: 120,
      valueGetter: (value) => value ?? '—',
    },
    {
      field: 'price_min',
      headerName: 'Price',
      width: 150,
      align: 'right',
      headerAlign: 'right',
      valueGetter: (_v, row) =>
        row.price_min === null
          ? '—'
          : Number(row.price_min) === Number(row.price_max)
            ? format(row.price_min)
            : `${format(row.price_min)} – ${format(row.price_max)}`,
    },
    {
      field: 'is_active',
      headerName: 'Status',
      width: 110,
      sortable: false,
      renderCell: ({ row }) =>
        row.deleted_at ? (
          <Label variant="soft" color="error">
            Deleted
          </Label>
        ) : (
          <Label variant="soft" color={row.is_active ? 'success' : 'default'}>
            {row.is_active ? 'Active' : 'Hidden'}
          </Label>
        ),
    },
    {
      field: 'actions',
      type: 'actions',
      width: 60,
      getActions: ({ row }) =>
        [
          !row.deleted_at && (
            <GridActionsCellItem
              key="open"
              showInMenu
              icon={<Iconify icon={can('products.manage') ? 'solar:pen-bold' : 'solar:eye-bold'} />}
              label={can('products.manage') ? 'Edit' : 'View'}
              onClick={() => router.push(paths.dashboard.products.edit(row.id))}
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
          can('products.delete') && !row.deleted_at && (
            <GridActionsCellItem
              key="delete"
              showInMenu
              icon={<Iconify icon="solar:trash-bin-trash-bold" />}
              label="Delete"
              sx={{ color: 'error.main' }}
              onClick={() => setDeleting(row)}
            />
          ),
          can('products.delete') && row.deleted_at && (
            <GridActionsCellItem
              key="restore"
              showInMenu
              icon={<Iconify icon="solar:restart-bold" />}
              label="Restore"
              onClick={() => restore.mutate(row)}
            />
          ),
        ].filter(Boolean),
    },
  ];

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading="Catalog"
        links={[{ name: 'Dashboard', href: paths.dashboard.root }, { name: 'Products' }]}
        action={
          <Box sx={{ gap: 1, display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <ProductCsvButtons
              exportParams={{
                ...table.params,
                categoryIds: table.filters.category
                  ? categoryWithDescendants(tree.data, table.filters.category)
                  : undefined,
              }}
            />
            {can('products.manage') && (
              <>
                <Button
                  variant="outlined"
                  startIcon={<Iconify icon="mingcute:add-line" />}
                  onClick={() => router.push(`${paths.dashboard.products.new}?type=service`)}
                >
                  Add service
                </Button>
                <Button
                  variant="contained"
                  startIcon={<Iconify icon="mingcute:add-line" />}
                  onClick={() => router.push(paths.dashboard.products.new)}
                >
                  Add product
                </Button>
              </>
            )}
          </Box>
        }
        sx={{ mb: 3 }}
      />

      <CatalogTabs sx={{ mb: 3 }} />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder="Search name, SKU or barcode…"
          filters={filterDefs}
        />
        <ListFiltersResult table={table} filters={filterDefs} />

        {(table.error || tree.error) && (
          <Alert severity="error" sx={{ mx: 2.5, mb: 2 }}>
            {getErrorMessage(table.error ?? tree.error)}
          </Alert>
        )}

        <DataGrid
          {...table.gridProps}
          loading={table.gridProps.loading || tree.isPending}
          columns={columns}
          autoHeight
          rowHeight={68}
          disableRowSelectionOnClick
          disableColumnMenu
          onRowClick={({ row }) =>
            !row.deleted_at && router.push(paths.dashboard.products.edit(row.id))
          }
          localeText={{
            noRowsLabel: showingDeleted
              ? 'No deleted products'
              : table.params.q || Object.keys(table.filters).length
                ? 'Nothing matches these filters'
                : 'No products yet. Add one, or import a CSV.',
          }}
          sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
        />
      </Card>

      <ProductHistoryDialog product={historyOf} onClose={() => setHistoryOf(null)} />

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        content="It can't be sold any more. Its sales and history stay, and it can be restored from the Deleted filter."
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
