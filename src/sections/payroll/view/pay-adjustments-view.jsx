import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { DataGrid, GridActionsCellItem } from '@mui/x-data-grid';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { fDate } from 'src/utils/format-time';

import { DashboardContent } from 'src/layouts/dashboard';
import { useCurrencies, useServerTable } from 'src/hooks';
import {
  payrollKeys,
  getErrorMessage,
  ADJUSTMENT_KINDS,
  PAYROLL_STATUSES,
  fetchPayAdjustments,
  deletePayAdjustment,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { HistoryDialog } from 'src/components/record-history';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { usePermissions } from 'src/auth/hooks';

import { PayAdjustmentDialog } from '../pay-adjustment-dialog';
import { StaffHeader, useStaffOptions, staffOptionLabel } from '../payroll-shared';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'effective_on', direction: 'desc' };

export function PayAdjustmentsView() {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { format, base } = useCurrencies();
  const manage = can('payroll.run');
  const staff = useStaffOptions();

  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [history, setHistory] = useState(null);

  const table = useServerTable({
    queryKey: payrollKeys.adjustments,
    fetcher: (params) =>
      fetchPayAdjustments({
        ...params,
        filters: {
          staffId: params.filters.staff || null,
          kind: params.filters.kind || null,
          waiting: params.filters.run === 'waiting',
        },
      }),
    defaultSort: DEFAULT_SORT,
    filterKeys: ['staff', 'kind', 'run'],
  });

  const remove = useMutation({
    mutationFn: (row) => deletePayAdjustment(row.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toast.success('Deleted');
      setDeleting(null);
    },
  });

  const locked = (row) => row.payroll_status === 'approved' || row.payroll_status === 'paid';

  const filterDefs = [
    {
      key: 'staff',
      label: 'Who',
      allLabel: 'Everyone',
      minWidth: 170,
      options: (staff.data ?? []).map((s) => ({ value: s.id, label: staffOptionLabel(s) })),
    },
    {
      key: 'kind',
      label: 'What',
      allLabel: 'Everything',
      minWidth: 150,
      options: Object.entries(ADJUSTMENT_KINDS).map(([value, k]) => ({ value, label: k.label })),
    },
    {
      key: 'run',
      label: 'Payroll',
      allLabel: 'Any',
      minWidth: 170,
      options: [{ value: 'waiting', label: 'Not in a run yet' }],
    },
  ];

  const columns = [
    {
      field: 'effective_on',
      headerName: 'Date',
      width: 120,
      renderCell: ({ row }) => fDate(row.effective_on),
    },
    { field: 'staff_name', headerName: 'Who', flex: 1, minWidth: 150 },
    {
      field: 'kind',
      headerName: 'What',
      width: 120,
      sortable: false,
      renderCell: ({ row }) => (
        <Label variant="soft" color={ADJUSTMENT_KINDS[row.kind]?.color}>
          {ADJUSTMENT_KINDS[row.kind]?.label}
        </Label>
      ),
    },
    { field: 'note', headerName: 'Note', flex: 1, minWidth: 160, sortable: false },
    {
      field: 'amount_base',
      headerName: 'Amount',
      width: 170,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => (
        <Typography variant="body2" sx={{ textAlign: 'right' }}>
          {format(row.amount, row.currency)}
          {row.currency !== base?.code && (
            <Typography
              component="span"
              variant="caption"
              sx={{ display: 'block', color: 'text.secondary' }}
            >
              {format(row.amount_base, base?.code)}
            </Typography>
          )}
        </Typography>
      ),
    },
    {
      field: 'payroll_number',
      headerName: 'Payroll',
      width: 140,
      sortable: false,
      renderCell: ({ row }) =>
        row.payroll_number ? (
          <Label
            component={RouterLink}
            href={paths.dashboard.staffPayrollRun(row.payroll_run_id)}
            variant="soft"
            color={PAYROLL_STATUSES[row.payroll_status]?.color}
            sx={{ cursor: 'pointer' }}
          >
            {row.payroll_number}
          </Label>
        ) : (
          <Typography variant="caption" sx={{ color: 'text.disabled' }}>
            Next run
          </Typography>
        ),
    },
    {
      field: 'actions',
      type: 'actions',
      width: 56,
      getActions: ({ row }) =>
        [
          manage && !locked(row) && (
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
              onClick={() => setHistory(row)}
            />
          ),
          manage && !locked(row) && (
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
      <StaffHeader
        title="Bonuses, deductions & advances"
        links={[{ name: 'Payroll', href: paths.dashboard.staffPayroll }, { name: 'Adjustments' }]}
        action={
          manage && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setEditing('new')}
            >
              Add
            </Button>
          )
        }
      />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder="Search name, note or run…"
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
          localeText={{ noRowsLabel: 'Nothing recorded' }}
          sx={{
            border: 0,
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 52 },
          }}
        />
      </Card>

      {editing && (
        <PayAdjustmentDialog
          adjustment={editing === 'new' ? null : editing}
          staff={(staff.data ?? []).filter((s) => s.status === 'active')}
          onClose={() => setEditing(null)}
        />
      )}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete this?"
        content={
          deleting &&
          `${ADJUSTMENT_KINDS[deleting.kind].label} for ${deleting.staff_name}: ${format(deleting.amount, deleting.currency)}.`
        }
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

      <HistoryDialog
        open={!!history}
        onClose={() => setHistory(null)}
        title={history ? `${history.staff_name} · ${ADJUSTMENT_KINDS[history.kind].label}` : ''}
        table="pay_adjustments"
        id={history?.id}
      />
    </DashboardContent>
  );
}
