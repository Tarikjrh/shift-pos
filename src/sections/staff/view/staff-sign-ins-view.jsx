import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import { DataGrid } from '@mui/x-data-grid';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';

import { fFromNow, fDateTime } from 'src/utils/format-time';

import { useServerTable } from 'src/hooks';
import { DashboardContent } from 'src/layouts/dashboard';
import { staffKeys, signInKeys, fetchSignIns, fetchStaffList, getErrorMessage } from 'src/api';

import { Label } from 'src/components/label';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { StaffTabs } from '../staff-tabs';

// ----------------------------------------------------------------------

const OUTCOMES = {
  success: { label: 'Signed in', color: 'success' },
  wrong_pin: { label: 'Wrong PIN', color: 'warning' },
  locked_out: { label: 'Locked out', color: 'error' },
  not_allowed: { label: 'Not allowed', color: 'error' },
};

const METHODS = {
  pin: 'PIN at till',
  password: 'Email & password',
  invite: 'Accepted invite',
  recovery: 'Password reset',
  magic_link: 'Email link',
  other: 'Other',
};

const DEFAULT_SORT = { field: 'created_at', direction: 'desc' };

const STAFF_FOR_FILTER = {
  page: 0,
  pageSize: 200,
  q: '',
  sort: { field: 'display_name', direction: 'asc' },
  filters: {},
};

export function StaffSignInsView() {
  const table = useServerTable({
    queryKey: signInKeys.list,
    fetcher: fetchSignIns,
    defaultSort: DEFAULT_SORT,
    defaultPageSize: 50,
    filterKeys: ['outcome', 'method', 'staff'],
  });

  const staff = useQuery({
    queryKey: staffKeys.list(STAFF_FOR_FILTER),
    queryFn: () => fetchStaffList(STAFF_FOR_FILTER),
  });

  const columns = [
    {
      field: 'created_at',
      headerName: 'When',
      width: 190,
      renderCell: ({ row }) => (
        <Box sx={{ height: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <Typography variant="body2">{fDateTime(row.created_at)}</Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {fFromNow(row.created_at)}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'staff',
      headerName: 'Who',
      flex: 1,
      minWidth: 180,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ gap: 1.5, height: 1, display: 'flex', alignItems: 'center' }}>
          <Avatar
            sx={{
              width: 28,
              height: 28,
              fontSize: 14,
              bgcolor: row.staff?.color ?? 'grey.500',
              color: 'common.white',
            }}
          >
            {row.staff?.display_name?.[0]?.toUpperCase() ?? '?'}
          </Avatar>
          <Typography variant="body2" noWrap>
            {row.staff?.display_name ?? 'Unknown login'}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'outcome',
      headerName: 'Result',
      width: 130,
      sortable: false,
      renderCell: ({ row }) => (
        <Label variant="soft" color={OUTCOMES[row.outcome]?.color ?? 'default'}>
          {OUTCOMES[row.outcome]?.label ?? row.outcome}
        </Label>
      ),
    },
    {
      field: 'method',
      headerName: 'How',
      width: 150,
      sortable: false,
      valueGetter: (_v, row) => METHODS[row.method] ?? row.method,
    },
    {
      field: 'where',
      headerName: 'Where',
      flex: 1,
      minWidth: 160,
      sortable: false,
      valueGetter: (_v, row) =>
        row.register ? `${row.register.name} · ${row.location?.name ?? ''}` : 'Web / back office',
    },
    {
      field: 'detail',
      headerName: 'Details',
      flex: 1,
      minWidth: 160,
      sortable: false,
      valueGetter: (_v, row) => row.detail ?? '',
    },
  ];

  const hasFilters = Object.keys(table.filters).length > 0;

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading="Staff"
        links={[
          { name: 'Dashboard', href: paths.dashboard.root },
          { name: 'Staff', href: paths.dashboard.staff },
          { name: 'Sign-ins' },
        ]}
        sx={{ mb: 3 }}
      />

      <StaffTabs sx={{ mb: 3 }} />

      <Card>
        <Box sx={{ p: 2.5, gap: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>
          <TextField
            select
            label="Person"
            value={table.filters.staff ?? ''}
            onChange={(e) => table.setFilter('staff', e.target.value)}
            sx={{ minWidth: 200 }}
          >
            <MenuItem value="">Everyone</MenuItem>
            {(staff.data?.rows ?? []).map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {s.display_name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Result"
            value={table.filters.outcome ?? ''}
            onChange={(e) => table.setFilter('outcome', e.target.value)}
            sx={{ minWidth: 160 }}
          >
            <MenuItem value="">Any result</MenuItem>
            {Object.entries(OUTCOMES).map(([value, { label }]) => (
              <MenuItem key={value} value={value}>
                {label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="How"
            value={table.filters.method ?? ''}
            onChange={(e) => table.setFilter('method', e.target.value)}
            sx={{ minWidth: 170 }}
          >
            <MenuItem value="">Any way</MenuItem>
            {Object.entries(METHODS).map(([value, label]) => (
              <MenuItem key={value} value={value}>
                {label}
              </MenuItem>
            ))}
          </TextField>
          {hasFilters && (
            <Button color="inherit" onClick={table.resetFilters}>
              Clear filters
            </Button>
          )}
        </Box>

        {table.error && (
          <Alert severity="error" sx={{ mx: 2.5, mb: 2 }}>
            {getErrorMessage(table.error)}
          </Alert>
        )}

        <DataGrid
          {...table.gridProps}
          columns={columns}
          autoHeight
          rowHeight={60}
          disableRowSelectionOnClick
          disableColumnMenu
          localeText={{
            noRowsLabel: hasFilters ? 'No sign-ins match these filters' : 'No sign-ins yet',
          }}
          sx={{ border: 0 }}
        />
      </Card>
    </DashboardContent>
  );
}
