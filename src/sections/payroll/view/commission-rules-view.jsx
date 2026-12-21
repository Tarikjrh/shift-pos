import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { DataGrid, GridActionsCellItem } from '@mui/x-data-grid';

import { paths } from 'src/routes/paths';

import { fDate } from 'src/utils/format-time';

import { describeRate } from 'src/payroll';
import { DashboardContent } from 'src/layouts/dashboard';
import { useServerTable, useBaseCurrency } from 'src/hooks';
import { tKey, useTranslate, gridLocaleText } from 'src/locales';
import {
  RULE_SCOPES,
  commissionKeys,
  getErrorMessage,
  fetchCommissionRules,
  deleteCommissionRule,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { HistoryDialog } from 'src/components/record-history';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { usePermissions } from 'src/auth/hooks';

import { StaffHeader, useStaffOptions } from '../payroll-shared';
import { CommissionRuleDialog } from '../commission-rule-dialog';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'scope_order', direction: 'asc' };

const SCOPE_COLORS = {
  product: 'primary',
  category: 'info',
  staff: 'secondary',
  default: 'default',
};

const SCOPE_LABELS = {
  product: tKey('Product'),
  category: tKey('Category'),
  staff: tKey('Staff default'),
  default: tKey('Default'),
};

export function CommissionRulesView() {
  const { t } = useTranslate('staff');
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { format } = useBaseCurrency();
  const manage = can('payroll.run');
  const staff = useStaffOptions(manage);

  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [history, setHistory] = useState(null);

  const table = useServerTable({
    queryKey: commissionKeys.rules,
    fetcher: fetchCommissionRules,
    defaultSort: DEFAULT_SORT,
    filterKeys: ['scope'],
  });

  const remove = useMutation({
    mutationFn: (rule) => deleteCommissionRule(rule.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: commissionKeys.all });
      toast.success(t('Rule deleted. Commission already earned stays.'));
      setDeleting(null);
    },
  });

  const filterDefs = [
    {
      key: 'scope',
      label: t('Applies to'),
      allLabel: t('Any'),
      minWidth: 200,
      options: Object.entries(RULE_SCOPES).map(([value, label]) => ({ value, label: t(label) })),
    },
  ];

  const target = (row) =>
    ({
      product: row.product_name,
      category: row.category_name,
      staff: row.staff_name,
      default: t('Everyone, everything'),
    })[row.scope];

  const columns = [
    {
      field: 'scope_order',
      headerName: t('Applies to'),
      flex: 1,
      minWidth: 240,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, gap: 1, display: 'flex', alignItems: 'center', minWidth: 0 }}>
          <Label variant="soft" color={SCOPE_COLORS[row.scope]}>
            {SCOPE_LABELS[row.scope] ? t(SCOPE_LABELS[row.scope]) : row.scope}
          </Label>
          <Typography variant="body2" noWrap>
            {target(row)}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'rate',
      headerName: t('Commission'),
      width: 160,
      renderCell: ({ row }) => describeRate(row, format),
    },
    { field: 'note', headerName: t('Note'), flex: 1, minWidth: 160, sortable: false },
    {
      field: 'updated_at',
      headerName: t('Changed'),
      width: 120,
      renderCell: ({ row }) => fDate(row.updated_at),
    },
    {
      field: 'actions',
      type: 'actions',
      width: 56,
      getActions: ({ row }) =>
        [
          manage && (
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
              onClick={() => setHistory(row)}
            />
          ),
          can('payroll.delete') && (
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
      <StaffHeader
        title={t('Commission rules')}
        links={[
          { name: t('Commissions'), href: paths.dashboard.staffCommissions },
          { name: t('Rules') },
        ]}
        action={
          manage && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setEditing('new')}
            >
              {t('New rule')}
            </Button>
          )
        }
      />

      <Alert severity="info" sx={{ mb: 3 }}>
        {t(
          'Each sale line earns its seller a commission from the most specific rule: the product, then its category (or the nearest parent category with a rule), then the seller’s own default, then the business default. Percentages are of the line after discounts and before tax. Rules apply to sales made after they’re saved.'
        )}
      </Alert>

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search product, category or staff…')}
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
          disableRowSelectionOnClick
          disableColumnMenu
          onRowDoubleClick={({ row }) => manage && setEditing(row)}
          localeText={{
            ...gridLocaleText(),
            noRowsLabel: t('No commission rules yet: nobody earns commission'),
          }}
          sx={{ border: 0 }}
        />
      </Card>

      {editing && (
        <CommissionRuleDialog
          rule={editing === 'new' ? null : editing}
          staff={staff.data ?? []}
          onClose={() => setEditing(null)}
        />
      )}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={t('Delete this rule?')}
        content={
          deleting &&
          t(
            '{{target}}: {{rate}}. Later sales fall back to the next rule; commission already earned stays.',
            { target: target(deleting), rate: describeRate(deleting, format) }
          )
        }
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

      <HistoryDialog
        open={!!history}
        onClose={() => setHistory(null)}
        title={history ? t('Rule: {{target}}', { target: target(history) }) : ''}
        table="commission_rules"
        id={history?.id}
      />
    </DashboardContent>
  );
}
