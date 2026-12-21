import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import { DataGrid } from '@mui/x-data-grid';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { DashboardContent } from 'src/layouts/dashboard';
import { useCurrencies, useServerTable } from 'src/hooks';
import {
  payrollKeys,
  getErrorMessage,
  fetchPayrollRuns,
  createPayrollRun,
  PAYROLL_STATUSES,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { usePermissions } from 'src/auth/hooks';

import { StaffHeader } from '../payroll-shared';
import { formatPeriod, nextRunPeriod } from '../payroll-utils';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'period_start', direction: 'desc' };

export function PayrollRunsView() {
  const router = useRouter();
  const { can } = usePermissions();
  const { format } = useCurrencies();
  const [creating, setCreating] = useState(false);

  const table = useServerTable({
    queryKey: payrollKeys.runs,
    fetcher: fetchPayrollRuns,
    defaultSort: DEFAULT_SORT,
    filterKeys: ['status'],
  });

  const lastRun = table.params.sort?.field === 'period_start' ? table.gridProps.rows?.[0] : null;

  const filterDefs = [
    {
      key: 'status',
      label: 'Status',
      allLabel: 'Any',
      minWidth: 150,
      options: Object.entries(PAYROLL_STATUSES).map(([value, s]) => ({ value, label: s.label })),
    },
  ];

  const columns = [
    {
      field: 'number',
      headerName: 'Run',
      width: 140,
      renderCell: ({ row }) => <Typography variant="subtitle2">{row.number}</Typography>,
    },
    {
      field: 'period_start',
      headerName: 'Period',
      flex: 1,
      minWidth: 200,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1 }}>
          <Typography variant="body2">{formatPeriod(row.period_start, row.period_end)}</Typography>
          {row.note && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {row.note}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 120,
      sortable: false,
      renderCell: ({ row }) => (
        <Label variant="soft" color={PAYROLL_STATUSES[row.status]?.color}>
          {PAYROLL_STATUSES[row.status]?.label}
        </Label>
      ),
    },
    {
      field: 'staff_count',
      headerName: 'People',
      width: 90,
      align: 'right',
      headerAlign: 'right',
      sortable: false,
    },
    {
      field: 'net_total',
      headerName: 'Net pay',
      width: 220,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, textAlign: 'right' }}>
          <Typography variant="body2">{format(row.net_total, row.currency)}</Typography>
          {(row.totals ?? []).some((t) => t.currency !== row.currency) && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {row.totals.map((t) => format(t.amount, t.currency)).join(' + ')}
            </Typography>
          )}
        </Box>
      ),
    },
  ];

  return (
    <DashboardContent>
      <StaffHeader
        links={[{ name: 'Payroll' }]}
        action={
          <Stack direction="row" spacing={1}>
            <Button
              component={RouterLink}
              href={paths.dashboard.staffPayAdjustments}
              variant="outlined"
              startIcon={<Iconify icon="solar:wad-of-money-bold" />}
            >
              Bonuses & advances
            </Button>
            {can('payroll.run') && (
              <Button
                variant="contained"
                startIcon={<Iconify icon="mingcute:add-line" />}
                onClick={() => setCreating(true)}
              >
                New payroll run
              </Button>
            )}
          </Stack>
        }
      />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder="Search run number or note…"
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
          onRowClick={({ row }) => router.push(paths.dashboard.staffPayrollRun(row.id))}
          localeText={{ noRowsLabel: 'No payroll runs yet' }}
          sx={{
            border: 0,
            '& .MuiDataGrid-row': { cursor: 'pointer' },
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 56 },
          }}
        />
      </Card>

      {creating && (
        <NewRunDialog
          suggested={nextRunPeriod(table.filters.status ? null : lastRun)}
          onCreated={(id) => router.push(paths.dashboard.staffPayrollRun(id))}
          onClose={() => setCreating(false)}
        />
      )}
    </DashboardContent>
  );
}

// ----------------------------------------------------------------------

function NewRunDialog({ suggested, onCreated, onClose }) {
  const queryClient = useQueryClient();
  const [start, setStart] = useState(suggested.start);
  const [end, setEnd] = useState(suggested.end);
  const [note, setNote] = useState('');

  const create = useMutation({
    mutationFn: () => createPayrollRun({ start, end, note }),
    meta: { silent: true },
    onSuccess: (id) => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toast.success('Draft payroll run created');
      onCreated(id);
    },
  });

  const ready = start && end && start <= end;

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) create.mutate();
        }}
      >
        <DialogTitle>New payroll run</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {create.error && <Alert severity="error">{getErrorMessage(create.error)}</Alert>}
            <Stack direction="row" spacing={2}>
              <TextField
                required
                type="date"
                label="From"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
                sx={{ flex: 1 }}
              />
              <TextField
                required
                type="date"
                label="To"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
                sx={{ flex: 1 }}
              />
            </Stack>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              The draft takes everyone with pay set up, their hours in the period, and the
              commissions, bonuses, deductions and advances not paid yet up to the last day.
              Salaries are paid for the share of each month the period covers.
            </Typography>
            <TextField
              label="Note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 500 } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" loading={create.isPending} disabled={!ready}>
            Create draft
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
