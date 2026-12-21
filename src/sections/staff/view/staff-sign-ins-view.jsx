import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import { DataGrid } from '@mui/x-data-grid';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';

import { fFromNow, fDateTime } from 'src/utils/format-time';

import { useServerTable } from 'src/hooks';
import { DashboardContent } from 'src/layouts/dashboard';
import { tKey, useTranslate, gridLocaleText } from 'src/locales';
import { staffKeys, signInKeys, fetchSignIns, fetchStaffList, getErrorMessage } from 'src/api';

import { Label } from 'src/components/label';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { StaffTabs } from '../staff-tabs';

// ----------------------------------------------------------------------

const OUTCOMES = {
  success: { label: tKey('Signed in'), color: 'success' },
  wrong_pin: { label: tKey('Wrong PIN'), color: 'warning' },
  locked_out: { label: tKey('Locked out'), color: 'error' },
  not_allowed: { label: tKey('Not allowed'), color: 'error' },
};

const METHODS = {
  pin: tKey('PIN at till'),
  password: tKey('Email & password'),
  invite: tKey('Accepted invite'),
  recovery: tKey('Password reset'),
  magic_link: tKey('Email link'),
  other: tKey('Other'),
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
  const { t } = useTranslate('staff');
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
      headerName: t('When'),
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
      headerName: t('Who'),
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
            {row.staff?.display_name ?? t('Unknown login')}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'outcome',
      headerName: t('Result'),
      width: 130,
      sortable: false,
      renderCell: ({ row }) => (
        <Label variant="soft" color={OUTCOMES[row.outcome]?.color ?? 'default'}>
          {OUTCOMES[row.outcome] ? t(OUTCOMES[row.outcome].label) : row.outcome}
        </Label>
      ),
    },
    {
      field: 'method',
      headerName: t('How'),
      width: 150,
      sortable: false,
      valueGetter: (_v, row) => (METHODS[row.method] ? t(METHODS[row.method]) : row.method),
    },
    {
      field: 'where',
      headerName: t('Where'),
      flex: 1,
      minWidth: 160,
      sortable: false,
      valueGetter: (_v, row) =>
        row.register
          ? `${row.register.name} · ${row.location?.name ?? ''}`
          : t('Web / back office'),
    },
    {
      field: 'detail',
      headerName: t('Details'),
      flex: 1,
      minWidth: 160,
      sortable: false,
      valueGetter: (_v, row) => row.detail ?? '',
    },
  ];

  const filterDefs = [
    {
      key: 'staff',
      label: t('Person'),
      allLabel: t('Everyone'),
      minWidth: 200,
      options: (staff.data?.rows ?? []).map((s) => ({ value: s.id, label: s.display_name })),
    },
    {
      key: 'outcome',
      label: t('Result'),
      allLabel: t('Any result'),
      options: Object.entries(OUTCOMES).map(([value, { label }]) => ({ value, label: t(label) })),
    },
    {
      key: 'method',
      label: t('How'),
      allLabel: t('Any way'),
      minWidth: 170,
      options: Object.entries(METHODS).map(([value, label]) => ({ value, label: t(label) })),
    },
  ];

  const hasFilters = Object.keys(table.filters).length > 0;

  return (
    <DashboardContent>
      <CustomBreadcrumbs
        heading={t('Staff')}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Staff'), href: paths.dashboard.staff },
          { name: t('Sign-ins') },
        ]}
        sx={{ mb: 3 }}
      />

      <StaffTabs sx={{ mb: 3 }} />

      <Card>
        <ListFilters table={table} filters={filterDefs} />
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
          rowHeight={60}
          disableRowSelectionOnClick
          disableColumnMenu
          localeText={{
            ...gridLocaleText(),
            noRowsLabel: hasFilters ? t('No sign-ins match these filters') : t('No sign-ins yet'),
          }}
          sx={{ border: 0 }}
        />
      </Card>
    </DashboardContent>
  );
}
