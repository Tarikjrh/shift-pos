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

import { fDate } from 'src/utils/format-time';

import { useServerTable } from 'src/hooks';
import { DashboardContent } from 'src/layouts/dashboard';
import { useTranslate, gridLocaleText } from 'src/locales';
import {
  expenseKeys,
  getErrorMessage,
  fetchRecurringExpenses,
  setRecurringExpenseActive,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { HistoryDialog } from 'src/components/record-history';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { usePermissions } from 'src/auth/hooks';

import { RecurringExpenseDialog } from '../recurring-expense-dialog';
import {
  ExpenseAmount,
  ExpenseHeader,
  useExpenseLocations,
  useExpenseCategories,
} from '../expense-shared';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'next_on', direction: 'asc' };

export function RecurringExpensesView() {
  const { t } = useTranslate('expenses');
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const manage = can('expenses.manage');
  const categories = useExpenseCategories();
  const places = useExpenseLocations();

  const [editing, setEditing] = useState(null);
  const [history, setHistory] = useState(null);

  const table = useServerTable({
    queryKey: expenseKeys.recurring,
    fetcher: (params) =>
      fetchRecurringExpenses({
        ...params,
        filters: {
          location: params.filters.location || null,
          status: params.filters.status || null,
        },
      }),
    defaultSort: DEFAULT_SORT,
    filterKeys: ['location', 'status'],
  });

  const toggle = useMutation({
    mutationFn: (row) => setRecurringExpenseActive(row.id, !row.is_active),
    onSuccess: (_d, row) => {
      queryClient.invalidateQueries({ queryKey: expenseKeys.all });
      toast.success(
        row.is_active
          ? t('{{name}} stopped', { name: row.name })
          : t('{{name}} resumed', { name: row.name })
      );
    },
  });

  const repeat = (row) =>
    row.unit === 'week'
      ? t('Every {{count}} weeks', { count: row.every })
      : t('Every {{count}} months', { count: row.every });

  const filterDefs = [
    {
      key: 'location',
      label: t('Location'),
      allLabel: t('All locations'),
      minWidth: 180,
      options: places.options.map((o) => ({ value: o.value || 'none', label: o.label })),
    },
    {
      key: 'status',
      label: t('Status'),
      allLabel: t('Any status'),
      minWidth: 140,
      options: [
        { value: 'active', label: t('Running') },
        { value: 'stopped', label: t('Stopped or ended') },
      ],
    },
  ];

  const columns = [
    {
      field: 'name',
      headerName: t('Name'),
      flex: 1,
      minWidth: 200,
      renderCell: ({ row }) => (
        <Box sx={{ minWidth: 0, py: 1 }}>
          <Typography variant="subtitle2" noWrap>
            {row.name}
          </Typography>
          <Typography variant="caption" component="div" noWrap sx={{ color: 'text.secondary' }}>
            {[
              row.payee,
              categories.byId[row.category_id]?.path ?? categories.label(row.category_name),
            ].join(' · ')}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'location_name',
      headerName: t('Location'),
      width: 150,
      sortable: false,
      renderCell: ({ row }) => row.location_name ?? t('Whole business'),
    },
    {
      field: 'amount',
      headerName: t('Amount'),
      width: 150,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => <ExpenseAmount amount={row.amount} currency={row.currency} />,
    },
    {
      field: 'every',
      headerName: t('Repeat'),
      width: 150,
      sortable: false,
      renderCell: ({ row }) => repeat(row),
    },
    {
      field: 'next_on',
      headerName: t('Next'),
      width: 150,
      renderCell: ({ row }) =>
        !row.is_active ? (
          <Label variant="soft">{t('Stopped')}</Label>
        ) : row.finished ? (
          <Label variant="soft">{t('Ended')}</Label>
        ) : (
          <Box>
            {fDate(row.next_on)}
            {row.ends_on && (
              <Typography variant="caption" component="div" sx={{ color: 'text.secondary' }}>
                {t('until {{date}}', { date: fDate(row.ends_on) })}
              </Typography>
            )}
          </Box>
        ),
    },
    {
      field: 'created_count',
      headerName: t('Created'),
      width: 100,
      sortable: false,
      align: 'right',
      headerAlign: 'right',
    },
    {
      field: 'actions',
      type: 'actions',
      width: 56,
      getActions: ({ row }) =>
        [
          <GridActionsCellItem
            key="expenses"
            showInMenu
            icon={<Iconify icon="solar:list-bold" />}
            label={t('See its expenses')}
            onClick={() => router.push(`${paths.dashboard.expenses.root}?recurring=${row.id}`)}
          />,
          manage && (
            <GridActionsCellItem
              key="edit"
              showInMenu
              icon={<Iconify icon="solar:pen-bold" />}
              label={t('Edit')}
              onClick={() => setEditing(row)}
            />
          ),
          manage && (
            <GridActionsCellItem
              key="toggle"
              showInMenu
              icon={
                <Iconify
                  icon={row.is_active ? 'solar:pause-circle-bold' : 'solar:play-circle-bold'}
                />
              }
              label={row.is_active ? t('Stop') : t('Resume')}
              onClick={() => toggle.mutate(row)}
            />
          ),
          can('audit.view') && (
            <GridActionsCellItem
              key="history"
              showInMenu
              icon={<Iconify icon="solar:clock-circle-bold" />}
              label={t('History')}
              onClick={() => setHistory(row)}
            />
          ),
        ].filter(Boolean),
    },
  ];

  return (
    <DashboardContent>
      <ExpenseHeader
        links={[{ name: t('Recurring') }]}
        action={
          manage && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setEditing('new')}
            >
              {t('Add a recurring expense')}
            </Button>
          )
        }
      />

      <Alert severity="info" variant="outlined" sx={{ mb: 3 }}>
        {t(
          'On each date an unpaid expense is created; pay it from Expenses (or at the till) once the bill is settled.'
        )}
      </Alert>

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search name, payee or description…')}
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
          localeText={{ ...gridLocaleText(), noRowsLabel: t('No recurring expenses') }}
          sx={{
            border: 0,
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 56 },
          }}
        />
      </Card>

      {editing && (
        <RecurringExpenseDialog
          recurring={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}

      <HistoryDialog
        open={!!history}
        onClose={() => setHistory(null)}
        title={history ? t('History · {{name}}', { name: history.name }) : ''}
        table="recurring_expenses"
        id={history?.id}
        fieldLabels={{
          name: t('Name'),
          location_id: t('Location'),
          category_id: t('Category'),
          payee: t('Paid to'),
          description: t('Description'),
          currency: t('Currency'),
          amount: t('Amount'),
          every: t('Every'),
          unit: t('Repeat'),
          next_on: t('Next date'),
          ends_on: t('Ends on'),
          due_days: t('Due after (days)'),
          is_active: t('Running'),
        }}
        lookups={{
          category_id: Object.fromEntries(categories.tree.map((c) => [c.id, c.path])),
          location_id: Object.fromEntries(places.working.locations.map((l) => [l.id, l.name])),
        }}
      />
    </DashboardContent>
  );
}
