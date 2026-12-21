import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Table from '@mui/material/Table';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Tooltip from '@mui/material/Tooltip';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import { DataGrid, GridActionsCellItem } from '@mui/x-data-grid';

import { fDate, fTime } from 'src/utils/format-time';

import { formatMinutes } from 'src/payroll';
import { DashboardContent } from 'src/layouts/dashboard';
import { useTranslate, gridLocaleText } from 'src/locales';
import { useServerTable, useWorkingLocation } from 'src/hooks';
import {
  timeKeys,
  payrollKeys,
  TIME_STATUSES,
  fetchTimesheet,
  deleteTimeEntry,
  getErrorMessage,
  fetchTimeEntries,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { HistoryDialog } from 'src/components/record-history';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { locationFilterDef, resolveLocationFilter } from 'src/sections/inventory/stock-utils';

import { usePermissions } from 'src/auth/hooks';

import { datesToIso } from '../payroll-utils';
import { TimeEntryDialog } from '../time-entry-dialog';
import {
  tablePeriod,
  StaffHeader,
  ReasonDialog,
  useStaffOptions,
  periodFilterDef,
  staffOptionLabel,
  CustomPeriodFields,
} from '../payroll-shared';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'clock_in', direction: 'desc' };

export function TimeView() {
  const { t } = useTranslate('staff');
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const manage = can('time.manage');
  const working = useWorkingLocation();
  const staff = useStaffOptions(manage);

  const [editing, setEditing] = useState(null); // null | 'new' | entry
  const [deleting, setDeleting] = useState(null);
  const [history, setHistory] = useState(null);

  const resolve = (filters) => ({
    dates: tablePeriod({ filters }),
    locationId: manage ? resolveLocationFilter(filters.location, working.locationId) : null,
  });

  const table = useServerTable({
    queryKey: (params) => timeKeys.list({ ...params, working: working.locationId }),
    fetcher: (params) => {
      const { dates, locationId } = resolve(params.filters);
      return fetchTimeEntries({
        ...params,
        filters: {
          ...datesToIso(dates),
          locationId,
          staffId: params.filters.staff || null,
          status: params.filters.status || null,
        },
      });
    },
    defaultSort: DEFAULT_SORT,
    filterKeys: ['period', 'from', 'to', 'location', 'staff', 'status'],
    enabled: !working.isPending,
  });

  const { dates, locationId } = resolve(table.filters);

  const sheet = useQuery({
    queryKey: timeKeys.sheet({ dates, locationId, staff: table.filters.staff }),
    queryFn: () =>
      fetchTimesheet({
        from: dates.from,
        to: dates.to,
        locationId,
        staffId: table.filters.staff || null,
      }),
    enabled: !!dates && !working.isPending,
  });

  const remove = useMutation({
    mutationFn: ({ id, reason }) => deleteTimeEntry(id, reason),
    meta: { silent: true },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: timeKeys.all });
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toast.success(t('Shift deleted'));
      setDeleting(null);
    },
  });

  const filterDefs = [
    periodFilterDef('this_week'),
    ...(manage
      ? [
          locationFilterDef({ locations: working.locations, working: working.location }),
          {
            key: 'staff',
            label: t('Who'),
            allLabel: t('Everyone'),
            minWidth: 170,
            options: (staff.data ?? []).map((s) => ({ value: s.id, label: staffOptionLabel(s) })),
          },
        ]
      : []),
    {
      key: 'status',
      label: t('Status'),
      allLabel: t('Any'),
      minWidth: 140,
      options: Object.entries(TIME_STATUSES).map(([value, s]) => ({ value, label: t(s.label) })),
    },
  ];
  const chipDefs = [
    ...filterDefs,
    { key: 'from', label: t('From') },
    { key: 'to', label: t('To') },
  ];

  const rule = sheet.data?.rule;

  const columns = [
    {
      field: 'staff_name',
      headerName: t('Who'),
      flex: 1,
      minWidth: 150,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" noWrap>
            {row.staff_name}
          </Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }} noWrap>
            {[row.location_name, row.register_name].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'clock_in',
      headerName: t('Shift'),
      minWidth: 200,
      flex: 1,
      renderCell: ({ row }) => (
        <Box sx={{ py: 1 }}>
          <Typography variant="body2">{fDate(row.clock_in)}</Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {fTime(row.clock_in)} – {row.clock_out ? fTime(row.clock_out) : t('now')}
            {row.break_minutes > 0 &&
              ` · ${t('{{time}} break', { time: formatMinutes(row.break_minutes) })}`}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'worked_minutes',
      headerName: t('Worked'),
      width: 100,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => formatMinutes(row.worked_minutes),
    },
    {
      field: 'status',
      headerName: t('Status'),
      width: 190,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ gap: 0.5, display: 'flex', flexWrap: 'wrap', py: 1 }}>
          {row.status !== 'closed' && (
            <Label variant="soft" color={TIME_STATUSES[row.status]?.color}>
              {TIME_STATUSES[row.status] ? t(TIME_STATUSES[row.status].label) : row.status}
            </Label>
          )}
          {row.corrected_at && (
            <Tooltip
              title={t('{{name}}: {{reason}}', {
                name: row.corrected_by_name ?? t('A manager'),
                reason: row.correction_reason ?? '',
              })}
            >
              <Label variant="outlined" color="warning">
                {row.source === 'manager' ? t('Added by hand') : t('Corrected')}
              </Label>
            </Tooltip>
          )}
          {row.payroll_number && (
            <Tooltip title={t('In an approved or paid payroll run: locked')}>
              <Label variant="soft" color="info">
                {row.payroll_number}
              </Label>
            </Tooltip>
          )}
        </Box>
      ),
    },
    {
      field: 'actions',
      type: 'actions',
      width: 56,
      getActions: ({ row }) =>
        [
          manage && !row.payroll_number && (
            <GridActionsCellItem
              key="edit"
              showInMenu
              icon={<Iconify icon="solar:pen-bold" />}
              label={row.status === 'closed' ? t('Correct') : t('Correct / clock out')}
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
          manage && !row.payroll_number && (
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
        links={[{ name: t('Time') }]}
        action={
          manage && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setEditing('new')}
            >
              {t('Add a shift')}
            </Button>
          )
        }
      />

      <Card sx={{ mb: 3 }}>
        <ListFilters table={table} filters={filterDefs}>
          <CustomPeriodFields table={table} />
        </ListFilters>
        <ListFiltersResult table={table} filters={chipDefs} />

        <CardHeader
          title={t('Timesheet')}
          subheader={
            rule &&
            (rule.period === 'day'
              ? t(
                  'Overtime after {{hours}} h per day. Open shifts aren’t counted until they’re closed.',
                  { hours: Number(rule.after_hours) }
                )
              : t(
                  'Overtime after {{hours}} h per week (Monday to Sunday). Open shifts aren’t counted until they’re closed.',
                  { hours: Number(rule.after_hours) }
                ))
          }
          sx={{ pt: 0 }}
        />
        {sheet.error && (
          <Alert severity="error" sx={{ m: 2.5 }}>
            {getErrorMessage(sheet.error)}
          </Alert>
        )}
        {!dates && (
          <Alert severity="info" sx={{ m: 2.5 }}>
            {t('Pick both dates.')}
          </Alert>
        )}
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small" sx={{ mt: 2 }}>
            <TableHead>
              <TableRow>
                <TableCell>{t('Who')}</TableCell>
                <TableCell align="right">{t('Days')}</TableCell>
                <TableCell align="right">{t('Worked')}</TableCell>
                <TableCell align="right">{t('Regular')}</TableCell>
                <TableCell align="right">{t('Overtime')}</TableCell>
                <TableCell align="right">{t('Open shifts')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {(sheet.data?.staff ?? []).map((s) => (
                <TableRow
                  key={s.staff_id}
                  hover
                  onClick={() => manage && table.setFilter('staff', s.staff_id)}
                  sx={{ cursor: manage ? 'pointer' : 'default' }}
                >
                  <TableCell>{s.name}</TableCell>
                  <TableCell align="right">{s.days_worked}</TableCell>
                  <TableCell align="right">{formatMinutes(s.total_minutes)}</TableCell>
                  <TableCell align="right">{formatMinutes(s.regular)}</TableCell>
                  <TableCell
                    align="right"
                    sx={{ color: Number(s.overtime) > 0 ? 'warning.main' : 'inherit' }}
                  >
                    {formatMinutes(s.overtime)}
                  </TableCell>
                  <TableCell align="right">{s.open_entries || '—'}</TableCell>
                </TableRow>
              ))}
              {sheet.data && sheet.data.staff.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} sx={{ color: 'text.secondary', py: 3 }}>
                    {t('No time in this period.')}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Box>
      </Card>

      <Card>
        <CardHeader title={t('Shifts')} sx={{ mb: 1 }} />
        {table.error && (
          <Alert severity="error" sx={{ mx: 2.5, mb: 2 }}>
            {getErrorMessage(table.error)}
          </Alert>
        )}
        <DataGrid
          {...table.gridProps}
          loading={table.gridProps.loading || working.isPending}
          columns={columns}
          autoHeight
          getRowHeight={() => 'auto'}
          disableRowSelectionOnClick
          disableColumnMenu
          localeText={{ ...gridLocaleText(), noRowsLabel: t('No shifts in this period') }}
          sx={{
            border: 0,
            '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', minHeight: 56 },
          }}
        />
      </Card>

      {editing && (
        <TimeEntryDialog
          entry={editing === 'new' ? null : editing}
          staff={(staff.data ?? []).filter((s) => s.status === 'active')}
          locations={working.locations}
          defaultLocationId={working.locationId}
          onClose={() => setEditing(null)}
        />
      )}

      {deleting && (
        <ReasonDialog
          title={t('Delete {{name}}’s shift?', { name: deleting.staff_name })}
          description={
            <Typography variant="body2">
              {t('{{date}}, {{start}} – {{end}} ({{worked}}). It stays in the history.', {
                date: fDate(deleting.clock_in),
                start: fTime(deleting.clock_in),
                end: deleting.clock_out ? fTime(deleting.clock_out) : t('now'),
                worked: formatMinutes(deleting.worked_minutes),
              })}
            </Typography>
          }
          confirmLabel={t('Delete')}
          pending={remove.isPending}
          error={remove.error}
          onConfirm={(reason) => remove.mutate({ id: deleting.id, reason })}
          onClose={() => {
            remove.reset();
            setDeleting(null);
          }}
        />
      )}

      <HistoryDialog
        open={!!history}
        onClose={() => setHistory(null)}
        title={history ? `${history.staff_name} · ${fDate(history.clock_in)}` : ''}
        table="time_entries"
        id={history?.id}
      />
    </DashboardContent>
  );
}
