import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Table from '@mui/material/Table';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Switch from '@mui/material/Switch';
import Tooltip from '@mui/material/Tooltip';
import Skeleton from '@mui/material/Skeleton';
import MenuItem from '@mui/material/MenuItem';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import FormControlLabel from '@mui/material/FormControlLabel';

import { useTranslate } from 'src/locales';
import { DashboardContent } from 'src/layouts/dashboard';
import { expenseKeys, getErrorMessage, saveExpenseCategory } from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { EmptyContent } from 'src/components/empty-content';
import { HistoryDialog } from 'src/components/record-history';

import { usePermissions } from 'src/auth/hooks';

import { ExpenseHeader, useExpenseCategories } from '../expense-shared';

// ----------------------------------------------------------------------

export function ExpenseCategoriesView() {
  const { t } = useTranslate('expenses');
  const { can } = usePermissions();
  const manage = can('expenses.manage');
  const categories = useExpenseCategories();

  const [editing, setEditing] = useState(null); // { parent_id } (new) | category
  const [historyOf, setHistoryOf] = useState(null);

  return (
    <DashboardContent>
      <ExpenseHeader
        links={[{ name: t('Categories') }]}
        action={
          manage && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setEditing({ parent_id: null })}
            >
              {t('Add category')}
            </Button>
          )
        }
      />

      <Card>
        {categories.isPending ? (
          <Skeleton variant="rounded" height={320} />
        ) : categories.error ? (
          <Alert severity="error" sx={{ m: 2.5 }}>
            {getErrorMessage(categories.error)}
          </Alert>
        ) : categories.tree.length === 0 ? (
          <EmptyContent title={t('No categories yet')} sx={{ py: 8 }} />
        ) : (
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>{t('Name')}</TableCell>
                <TableCell>{t('Status')}</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {categories.tree.map((c) => (
                <TableRow key={c.id} hover>
                  <TableCell sx={{ paddingInlineStart: 2 + c.depth * 3 }}>
                    <Box sx={{ gap: 1, display: 'flex', alignItems: 'center' }}>
                      {c.depth > 0 && (
                        <Box component="span" sx={{ color: 'text.disabled' }}>
                          └
                        </Box>
                      )}
                      <Typography variant="subtitle2">{categories.label(c.name)}</Typography>
                    </Box>
                  </TableCell>
                  <TableCell>
                    <Label variant="soft" color={c.is_active ? 'success' : 'default'}>
                      {c.is_active ? t('Active') : t('Archived')}
                    </Label>
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    {manage && (
                      <Tooltip title={t('Add a subcategory')}>
                        <IconButton onClick={() => setEditing({ parent_id: c.id })}>
                          <Iconify icon="solar:add-folder-bold" />
                        </IconButton>
                      </Tooltip>
                    )}
                    {manage && (
                      <Tooltip title={t('Edit')}>
                        <IconButton onClick={() => setEditing(c)}>
                          <Iconify icon="solar:pen-bold" />
                        </IconButton>
                      </Tooltip>
                    )}
                    {can('audit.view') && (
                      <Tooltip title={t('History')}>
                        <IconButton onClick={() => setHistoryOf(c)}>
                          <Iconify icon="solar:clock-circle-bold" />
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
          tree={categories.tree}
          label={categories.label}
          onClose={() => setEditing(null)}
        />
      )}

      <HistoryDialog
        open={!!historyOf}
        onClose={() => setHistoryOf(null)}
        title={t('History · {{name}}', { name: historyOf ? categories.label(historyOf.name) : '' })}
        table="expense_categories"
        id={historyOf?.id}
        fieldLabels={{
          name: t('Name'),
          parent_id: t('Inside'),
          sort: t('Order'),
          is_active: t('Active'),
        }}
        lookups={{ parent_id: Object.fromEntries(categories.tree.map((c) => [c.id, c.path])) }}
      />
    </DashboardContent>
  );
}

// ----------------------------------------------------------------------

function CategoryDialog({ category, parentId, tree, label, onClose }) {
  const { t } = useTranslate('expenses');
  const queryClient = useQueryClient();
  const isNew = !category;

  const [name, setName] = useState(category ? label(category.name) : '');
  const [parent, setParent] = useState((category ? category.parent_id : parentId) ?? '');
  const [sort, setSort] = useState(String(category?.sort ?? 0));
  const [active, setActive] = useState(category?.is_active ?? true);

  // a category can't move inside itself or its subcategories
  const parents = tree.filter((c) => !category || !c.path_ids.includes(category.id));

  const save = useMutation({
    mutationFn: () =>
      saveExpenseCategory({
        id: category?.id,
        // a seeded name shown translated stays as it was unless it was changed
        name: category && name === label(category.name) ? category.name : name,
        parent_id: parent,
        sort,
        is_active: active,
      }),
    meta: { silent: true },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: expenseKeys.categories });
      toast.success(isNew ? t('{{name}} added', { name }) : t('{{name}} saved', { name }));
      onClose();
    },
  });

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) save.mutate();
        }}
      >
        <DialogTitle>
          {isNew ? t('Add category') : t('Edit {{name}}', { name: label(category.name) })}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {save.error && <Alert severity="error">{getErrorMessage(save.error)}</Alert>}
            <TextField
              required
              autoFocus
              label={t('Name')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 80 } }}
            />
            <TextField
              select
              label={t('Inside')}
              value={parent}
              onChange={(e) => setParent(e.target.value)}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
            >
              <MenuItem value="">{t('— Top level —')}</MenuItem>
              {parents.map((c) => (
                <MenuItem key={c.id} value={c.id} sx={{ paddingInlineStart: 2 + c.depth * 2 }}>
                  {label(c.name)}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              type="number"
              label={t('Order')}
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              sx={{ width: 120 }}
            />
            <FormControlLabel
              control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} />}
              label={t('Active (archived categories can’t take new expenses)')}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button
            type="submit"
            variant="contained"
            loading={save.isPending}
            disabled={!name.trim()}
          >
            {isNew ? t('Add') : t('Save')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
