import { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { DataGrid, GridActionsCellItem } from '@mui/x-data-grid';

import { fDate } from 'src/utils/format-time';

import { DashboardContent } from 'src/layouts/dashboard';
import { useCurrencies, useServerTable } from 'src/hooks';
import { useTranslate, gridLocaleText } from 'src/locales';
import { expenseKeys, fetchExpenses, getErrorMessage, runRecurringExpenses } from 'src/api';

import { Iconify } from 'src/components/iconify';
import { HistoryDialog } from 'src/components/record-history';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import {
  ALL_LOCATIONS,
  locationFilterDef,
  resolveLocationFilter,
} from 'src/sections/inventory/stock-utils';

import { usePermissions } from 'src/auth/hooks';

import { ExpenseDialog } from '../expense-dialog';
import { ExpensePayDialog, ExpenseVoidDialog } from '../expense-pay-dialog';
import { expenseActions, ExpenseDetailDialog } from '../expense-detail-dialog';
import {
  periodDates,
  EXPENSE_METHODS,
  EXPENSE_PERIODS,
  EXPENSE_STATUSES,
  categoryWithDescendants,
} from '../expense-utils';
import {
  ExpenseAmount,
  ExpenseHeader,
  ExpenseStatusLabel,
  useExpenseLocations,
  useExpenseCategories,
} from '../expense-shared';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'spent_on', direction: 'desc' };
const BUSINESS = 'none';

export function ExpenseListView() {
  const { t } = useTranslate('expenses');
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { currencies } = useCurrencies();
  const categories = useExpenseCategories();
  const places = useExpenseLocations();
  const { working } = places;

  const [editing, setEditing] = useState(null); // 'new' | row
  const [viewing, setViewing] = useState(null); // id
  const [paying, setPaying] = useState(null);
  const [voiding, setVoiding] = useState(null);
  const [history, setHistory] = useState(null);

  // recurring expenses that came due (the database also does this every hour)
  useEffect(() => {
    runRecurringExpenses()
      .then((created) => {
        if (created > 0) queryClient.invalidateQueries({ queryKey: expenseKeys.all });
      })
      .catch(() => {});
  }, [queryClient]);

  const table = useServerTable({
    queryKey: (params) => expenseKeys.list({ ...params, working: working.locationId }),
    fetcher: (params) =>
      fetchExpenses({
        ...params,
        filters: {
          ...periodDates(params.filters.period),
          location:
            params.filters.location === BUSINESS
              ? BUSINESS
              : resolveLocationFilter(
                  params.filters.location || (params.filters.recurring ? ALL_LOCATIONS : ''),
                  working.locationId
                ),
          categoryIds: categoryWithDescendants(categories.tree, params.filters.category),
          status: params.filters.status || null,
          currency: params.filters.currency || null,
          recurringId: params.filters.recurring || null,
        },
      }),
    defaultSort: DEFAULT_SORT,
    filterKeys: ['location', 'period', 'category', 'status', 'currency', 'recurring'],
    enabled: !categories.isPending,
  });

  const locationDef = locationFilterDef({
    locations: working.locations,
    working: working.location,
  });
  const filterDefs = [
    {
      ...locationDef,
      label: t('Location'),
      allLabel: working.location
        ? t('Working location · {{name}}', { name: working.location.name })
        : t('All locations'),
      options: [
        ...locationDef.options.map((o) =>
          o.value === ALL_LOCATIONS ? { ...o, label: t('All locations') } : o
        ),
        ...(places.allLocations ? [{ value: BUSINESS, label: t('Whole business') }] : []),
      ],
    },
    {
      key: 'period',
      label: t('Period'),
      allLabel: t('Any time'),
      minWidth: 150,
      options: Object.entries(EXPENSE_PERIODS).map(([value, label]) => ({
        value,
        label: t(label),
      })),
    },
    {
      key: 'category',
      label: t('Category'),
      allLabel: t('Every category'),
      minWidth: 180,
      options: categories.tree.map((c) => ({
        value: c.id,
        label: categories.label(c.name),
        depth: c.depth,
      })),
    },
    {
      key: 'status',
      label: t('Status'),
      allLabel: t('Any status'),
      minWidth: 140,
      options: Object.entries(EXPENSE_STATUSES).map(([value, s]) => ({ value, label: t(s.label) })),
    },
    ...(currencies.length > 1
      ? [
          {
            key: 'currency',
            label: t('Currency'),
            allLabel: t('Any currency'),
            minWidth: 130,
            options: currencies.map((c) => ({ value: c.code, label: c.code })),
          },
        ]
      : []),
  ];

  const columns = [
    {
      field: 'spent_on',
      headerName: t('Date'),
      width: 116,
      renderCell: ({ row }) => fDate(row.spent_on),
    },
    {
      field: 'number',
      headerName: t('Number'),
      width: 118,
      renderCell: ({ row }) => (
        <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
          {row.number}
        </Typography>
      ),
    },
    {
      field: 'payee',
      headerName: t('Paid to'),
      flex: 1,
      minWidth: 200,
      renderCell: ({ row }) => (
        <Box sx={{ minWidth: 0, py: 1 }}>
          <Typography variant="subtitle2" noWrap>
            {row.payee}
          </Typography>
          <Typography variant="caption" component="div" noWrap sx={{ color: 'text.secondary' }}>
            {[
              categories.byId[row.category_id]?.path ?? categories.label(row.category_name),
              row.description,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'location_name',
      headerName: t('Location'),
      width: 150,
      sortable: false,
      renderCell: ({ row }) =>
        row.location_name ?? (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t('Whole business')}
          </Typography>
        ),
    },
    {
      field: 'base_amount',
      headerName: t('Amount'),
      width: 160,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => (
        <ExpenseAmount amount={row.amount} currency={row.currency} baseAmount={row.base_amount} />
      ),
    },
    {
      field: 'due_on',
      headerName: t('Status'),
      width: 150,
      renderCell: ({ row }) => (
        <Box>
          <ExpenseStatusLabel row={row} />
          {row.status === 'unpaid' && (
            <Typography
              variant="caption"
              component="div"
              sx={{ color: row.overdue ? 'error.main' : 'text.secondary' }}
            >
              {t('Due {{date}}', { date: fDate(row.due_on) })}
            </Typography>
          )}
          {row.status === 'paid' && row.register_session_id && (
            <Typography variant="caption" component="div" sx={{ color: 'text.secondary' }}>
              {t('From the drawer')}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      field: 'receipt_count',
      headerName: '',
      width: 44,
      sortable: false,
      renderCell: ({ row }) =>
        row.receipt_count > 0 && (
          <Tooltip title={t('{{count}} receipts', { count: row.receipt_count })}>
            <Iconify icon="solar:gallery-wide-bold" width={18} sx={{ color: 'text.secondary' }} />
          </Tooltip>
        ),
    },
    {
      field: 'actions',
      type: 'actions',
      width: 56,
      getActions: ({ row }) => {
        const may = expenseActions(row, can);
        return [
          may.pay && (
            <GridActionsCellItem
              key="pay"
              showInMenu
              icon={<Iconify icon="solar:dollar-bold-duotone" />}
              label={t('Pay')}
              onClick={() => setPaying(row)}
            />
          ),
          may.edit && (
            <GridActionsCellItem
              key="edit"
              showInMenu
              icon={<Iconify icon="solar:pen-bold" />}
              label={t('Edit')}
              onClick={() => setEditing(row)}
            />
          ),
          may.history && (
            <GridActionsCellItem
              key="history"
              showInMenu
              icon={<Iconify icon="solar:clock-circle-bold" />}
              label={t('History')}
              onClick={() => setHistory(row)}
            />
          ),
          may.void && (
            <GridActionsCellItem
              key="void"
              showInMenu
              icon={<Iconify icon="solar:close-circle-bold" />}
              label={t('Void')}
              sx={{ color: 'error.main' }}
              onClick={() => setVoiding(row)}
            />
          ),
        ].filter(Boolean);
      },
    },
  ];

  return (
    <DashboardContent>
      <ExpenseHeader
        action={
          can('expenses.manage') && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setEditing('new')}
            >
              {t('Record an expense')}
            </Button>
          )
        }
      />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search number, payee, description or reference…')}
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
          onRowClick={({ row }) => setViewing(row.id)}
          localeText={{ ...gridLocaleText(), noRowsLabel: t('No expenses') }}
          sx={{
            border: 0,
            '& .MuiDataGrid-row': { cursor: 'pointer' },
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 56 },
          }}
        />
      </Card>

      {viewing && (
        <ExpenseDetailDialog
          id={viewing}
          onClose={() => setViewing(null)}
          onEdit={(row) => setEditing(row)}
          onPay={(row) => setPaying(row)}
          onVoid={(row) => setVoiding(row)}
          onHistory={(row) => setHistory(row)}
        />
      )}
      {editing && (
        <ExpenseDialog
          expense={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => editing === 'new' && setViewing(saved.id)}
        />
      )}
      {paying && <ExpensePayDialog expense={paying} onClose={() => setPaying(null)} />}
      {voiding && <ExpenseVoidDialog expense={voiding} onClose={() => setVoiding(null)} />}

      <HistoryDialog
        open={!!history}
        onClose={() => setHistory(null)}
        title={history ? t('History · {{number}}', { number: history.number }) : ''}
        table="expenses"
        id={history?.id}
        fieldLabels={{
          status: t('Status'),
          location_id: t('Location'),
          category_id: t('Category'),
          payee: t('Paid to'),
          description: t('Description'),
          reference: t('Reference'),
          note: t('Note'),
          spent_on: t('Date'),
          due_on: t('Due'),
          currency: t('Currency'),
          amount: t('Amount'),
          exchange_rate: t('Rate'),
          base_amount: t('Base amount'),
          paid_on: t('Paid on'),
          paid_method: t('Method'),
          paid_currency: t('Paid in'),
          paid_amount: t('Amount paid'),
          paid_reference: t('Payment reference'),
          void_reason: t('Reason'),
          receipts: t('Receipts'),
        }}
        hiddenFields={[
          'recorded_by',
          'paid_by',
          'paid_at',
          'paid_approved_by',
          'voided_by',
          'voided_at',
          'register_session_id',
          'recurring_id',
          'supplier_id',
        ]}
        lookups={{
          category_id: Object.fromEntries(categories.tree.map((c) => [c.id, c.path])),
          location_id: Object.fromEntries(working.locations.map((l) => [l.id, l.name])),
          status: Object.fromEntries(
            Object.entries(EXPENSE_STATUSES).map(([key, s]) => [key, t(s.label)])
          ),
          receipts: (list) =>
            Array.isArray(list) ? list.map((r) => r.name).join(', ') : undefined,
          paid_method: Object.fromEntries(
            Object.entries(EXPENSE_METHODS).map(([key, label]) => [key, t(label)])
          ),
        }}
      />
    </DashboardContent>
  );
}
