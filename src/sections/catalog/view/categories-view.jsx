import * as z from 'zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Table from '@mui/material/Table';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Tooltip from '@mui/material/Tooltip';
import Skeleton from '@mui/material/Skeleton';
import TableRow from '@mui/material/TableRow';
import MenuItem from '@mui/material/MenuItem';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { DashboardContent } from 'src/layouts/dashboard';
import {
  categoryKeys,
  createCategory,
  deleteCategory,
  updateCategory,
  getErrorMessage,
  fetchCategoryTree,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { Form, Field } from 'src/components/hook-form';
import { EmptyContent } from 'src/components/empty-content';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { HistoryDialog } from 'src/components/record-history';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { usePermissions } from 'src/auth/hooks';

import { CatalogTabs } from '../catalog-tabs';

// ----------------------------------------------------------------------

export function CategoriesView() {
  const queryClient = useQueryClient();
  const { can } = usePermissions();

  const [editing, setEditing] = useState(null); // null | { parent_id } (new) | category
  const [deleting, setDeleting] = useState(null);
  const [historyOf, setHistoryOf] = useState(null);

  const tree = useQuery({ queryKey: categoryKeys.tree, queryFn: fetchCategoryTree });

  const remove = useMutation({
    mutationFn: (category) => deleteCategory(category.id),
    onSuccess: (_d, category) => {
      queryClient.invalidateQueries({ queryKey: categoryKeys.all });
      toast.success(`${category.name} deleted`);
      setDeleting(null);
    },
  });

  const categories = tree.data ?? [];

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading="Catalog"
        links={[
          { name: 'Dashboard', href: paths.dashboard.root },
          { name: 'Products', href: paths.dashboard.products.root },
          { name: 'Categories' },
        ]}
        action={
          can('products.manage') && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setEditing({ parent_id: null })}
            >
              Add category
            </Button>
          )
        }
        sx={{ mb: 3 }}
      />

      <CatalogTabs sx={{ mb: 3 }} />

      <Card>
        {tree.isPending ? (
          <Skeleton variant="rounded" height={320} />
        ) : tree.error ? (
          <Alert severity="error" sx={{ m: 2.5 }}>
            {getErrorMessage(tree.error)}
          </Alert>
        ) : categories.length === 0 ? (
          <EmptyContent
            title="No categories yet"
            description="Group products and services, e.g. Hair › Color. Categories can be nested."
            sx={{ py: 8 }}
          />
        ) : (
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell align="right">Products</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right" />
              </TableRow>
            </TableHead>
            <TableBody>
              {categories.map((c) => (
                <TableRow key={c.id} hover>
                  <TableCell sx={{ pl: 2 + c.depth * 3 }}>
                    <Box sx={{ gap: 1, display: 'flex', alignItems: 'center' }}>
                      {c.depth > 0 && (
                        <Box component="span" sx={{ color: 'text.disabled' }}>
                          └
                        </Box>
                      )}
                      {c.color && (
                        <Box
                          sx={{ width: 12, height: 12, borderRadius: '50%', bgcolor: c.color }}
                        />
                      )}
                      <Typography variant="subtitle2">{c.name}</Typography>
                    </Box>
                  </TableCell>
                  <TableCell align="right">
                    {c.product_count > 0 ? (
                      <RouterLink
                        href={`${paths.dashboard.products.root}?category=${c.id}`}
                        style={{ color: 'inherit' }}
                      >
                        {c.product_count}
                      </RouterLink>
                    ) : (
                      <Box component="span" sx={{ color: 'text.disabled' }}>
                        0
                      </Box>
                    )}
                  </TableCell>
                  <TableCell>
                    <Label variant="soft" color={c.is_active ? 'success' : 'default'}>
                      {c.is_active ? 'Active' : 'Hidden'}
                    </Label>
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    {can('products.manage') && (
                      <Tooltip title="Add a subcategory">
                        <IconButton onClick={() => setEditing({ parent_id: c.id })}>
                          <Iconify icon="solar:add-folder-bold" />
                        </IconButton>
                      </Tooltip>
                    )}
                    {can('products.manage') && (
                      <Tooltip title="Edit">
                        <IconButton onClick={() => setEditing(c)}>
                          <Iconify icon="solar:pen-bold" />
                        </IconButton>
                      </Tooltip>
                    )}
                    {can('audit.view') && (
                      <Tooltip title="History">
                        <IconButton onClick={() => setHistoryOf(c)}>
                          <Iconify icon="solar:clock-circle-bold" />
                        </IconButton>
                      </Tooltip>
                    )}
                    {can('products.delete') && (
                      <Tooltip title="Delete">
                        <IconButton color="error" onClick={() => setDeleting(c)}>
                          <Iconify icon="solar:trash-bin-trash-bold" />
                        </IconButton>
                      </Tooltip>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {editing && (
        <CategoryDialog
          category={editing.id ? editing : null}
          parentId={editing.parent_id}
          tree={categories}
          onClose={() => setEditing(null)}
        />
      )}

      <HistoryDialog
        open={!!historyOf}
        onClose={() => setHistoryOf(null)}
        title={`History · ${historyOf?.name ?? ''}`}
        table="categories"
        id={historyOf?.id}
        fieldLabels={{ parent_id: 'Inside', is_active: 'Active' }}
        lookups={{ parent_id: Object.fromEntries(categories.map((c) => [c.id, c.path])) }}
      />

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        content="Only empty categories can be deleted: move their products and subcategories first. An admin can restore it."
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

const CategorySchema = z.object({
  name: z.string().trim().min(1, { error: 'Name is required' }).max(80),
  parent_id: z.string(),
  color: z.string(),
  sort: z.coerce.number().int(),
  is_active: z.boolean(),
});

function CategoryDialog({ category, parentId, tree, onClose }) {
  const queryClient = useQueryClient();
  const isNew = !category;

  const methods = useForm({
    resolver: zodResolver(CategorySchema),
    defaultValues: {
      name: category?.name ?? '',
      parent_id: (category ? category.parent_id : parentId) ?? '',
      color: category?.color ?? '',
      sort: category?.sort ?? 0,
      is_active: category?.is_active ?? true,
    },
  });

  const {
    watch,
    setValue,
    handleSubmit,
    formState: { isSubmitting },
  } = methods;

  // a category can't move inside itself or its subcategories
  const parents = tree.filter((c) => !category || !c.path_ids.includes(category.id));

  const save = useMutation({
    mutationFn: (values) =>
      isNew ? createCategory(values) : updateCategory({ id: category.id, ...values }),
    onSuccess: (_d, values) => {
      queryClient.invalidateQueries({ queryKey: categoryKeys.all });
      toast.success(isNew ? `${values.name} added` : `${values.name} saved`);
      onClose();
    },
  });

  const onSubmit = handleSubmit((values) => save.mutateAsync(values).catch(() => {}));
  const color = watch('color');

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <Form methods={methods} onSubmit={onSubmit}>
        <DialogTitle>{isNew ? 'Add category' : `Edit ${category.name}`}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <Field.Text name="name" label="Name" autoFocus />
            <Field.Select name="parent_id" label="Inside">
              <MenuItem value="">— Top level —</MenuItem>
              {parents.map((c) => (
                <MenuItem key={c.id} value={c.id} sx={{ pl: 2 + c.depth * 2 }}>
                  {c.name}
                </MenuItem>
              ))}
            </Field.Select>
            <Box sx={{ gap: 2, display: 'flex', alignItems: 'center' }}>
              <Field.Text
                name="color"
                label="Color on the till"
                type="color"
                sx={{ width: 160 }}
                value={color || '#9e9e9e'}
                onChange={(e) => setValue('color', e.target.value)}
              />
              {color && (
                <Button size="small" color="inherit" onClick={() => setValue('color', '')}>
                  No color
                </Button>
              )}
              <Field.Text name="sort" label="Order" type="number" sx={{ width: 100, ml: 'auto' }} />
            </Box>
            <Field.Switch name="is_active" label="Active (shown on the till)" />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" loading={isSubmitting}>
            {isNew ? 'Add' : 'Save'}
          </Button>
        </DialogActions>
      </Form>
    </Dialog>
  );
}
