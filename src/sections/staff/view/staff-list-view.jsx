import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { DataGrid, GridActionsCellItem } from '@mui/x-data-grid';

import { paths } from 'src/routes/paths';

import { useServerTable } from 'src/hooks';
import { DashboardContent } from 'src/layouts/dashboard';
import { useTranslate, gridLocaleText } from 'src/locales';
import {
  roleKeys,
  staffKeys,
  fetchRoles,
  deleteStaff,
  locationKeys,
  fetchLocations,
  fetchStaffList,
  getErrorMessage,
  createStaffLogin,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { StaffPayDialog } from 'src/sections/payroll/staff-pay-dialog';

import { usePermissions } from 'src/auth/hooks';

import { StaffTabs } from '../staff-tabs';
import { SetPinDialog } from '../set-pin-dialog';
import { StaffFormDialog } from '../staff-form-dialog';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'display_name', direction: 'asc' };

export function StaffListView() {
  const { t } = useTranslate('staff');
  const queryClient = useQueryClient();
  const { can, staffId: myStaffId } = usePermissions();

  const [editing, setEditing] = useState(null); // null | 'new' | staff
  const [pinFor, setPinFor] = useState(null);
  const [payFor, setPayFor] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const table = useServerTable({
    queryKey: staffKeys.list,
    fetcher: fetchStaffList,
    defaultSort: DEFAULT_SORT,
    filterKeys: ['status', 'role'],
  });

  const roles = useQuery({ queryKey: roleKeys.list, queryFn: fetchRoles });
  const locations = useQuery({ queryKey: locationKeys.list, queryFn: fetchLocations });
  const locationName = useMemo(
    () => Object.fromEntries((locations.data ?? []).map((l) => [l.id, l.name])),
    [locations.data]
  );

  const createLogin = useMutation({
    mutationFn: createStaffLogin,
    onSuccess: (_d, { mode, staff }) => {
      queryClient.invalidateQueries({ queryKey: staffKeys.all });
      toast.success(
        mode === 'invite'
          ? t('Invite sent to {{email}}', { email: staff.email })
          : t('{{name}} can now sign in at tills with their PIN', { name: staff.display_name })
      );
    },
  });

  const remove = useMutation({
    mutationFn: (staff) => deleteStaff(staff.id),
    onSuccess: (_d, staff) => {
      queryClient.invalidateQueries({ queryKey: staffKeys.all });
      queryClient.invalidateQueries({ queryKey: roleKeys.all });
      toast.success(t('{{name}} deleted', { name: staff.display_name }));
      setDeleting(null);
    },
  });

  const filterDefs = [
    {
      key: 'role',
      label: t('Role'),
      allLabel: t('All roles'),
      options: (roles.data ?? []).map((r) => ({ value: r.id, label: r.name })),
    },
    {
      key: 'status',
      label: t('Status'),
      allLabel: t('Any status'),
      minWidth: 140,
      options: [
        { value: 'active', label: t('Active') },
        { value: 'inactive', label: t('Inactive') },
      ],
    },
  ];

  const columns = [
    {
      field: 'display_name',
      headerName: t('Name'),
      flex: 1.4,
      minWidth: 220,
      renderCell: ({ row }) => (
        <Box sx={{ gap: 1.5, display: 'flex', alignItems: 'center', height: 1 }}>
          <Avatar
            sx={{ width: 36, height: 36, bgcolor: row.color ?? 'grey.500', color: 'common.white' }}
          >
            {row.first_name?.[0]?.toUpperCase()}
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" noWrap>
              {row.display_name}
              {row.id === myStaffId && (
                <Typography
                  component="span"
                  variant="caption"
                  sx={{ ml: 1, color: 'text.secondary' }}
                >
                  {t('(you)')}
                </Typography>
              )}
            </Typography>
            <Typography variant="caption" noWrap sx={{ color: 'text.secondary', display: 'block' }}>
              {row.email ?? row.phone ?? '—'}
            </Typography>
          </Box>
        </Box>
      ),
    },
    {
      field: 'role',
      headerName: t('Role'),
      flex: 0.8,
      minWidth: 120,
      sortable: false,
      valueGetter: (_v, row) => row.role?.name,
    },
    {
      field: 'locations',
      headerName: t('Locations'),
      flex: 1,
      minWidth: 160,
      sortable: false,
      valueGetter: (_v, row) =>
        row.all_locations || row.role?.permissions?.includes('*')
          ? t('All locations')
          : row.location_ids.map((id) => locationName[id] ?? '…').join(', '),
    },
    {
      field: 'access',
      headerName: t('Sign-in'),
      flex: 0.9,
      minWidth: 150,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ gap: 0.5, display: 'flex', alignItems: 'center', height: 1, flexWrap: 'wrap' }}>
          <Label variant="soft" color={row.user_id ? 'success' : 'default'}>
            {row.user_id ? t('Login') : t('No login')}
          </Label>
          <Label variant="soft" color={row.pin_set_at ? 'info' : 'default'}>
            {row.pin_set_at ? t('PIN') : t('No PIN')}
          </Label>
        </Box>
      ),
    },
    {
      field: 'status',
      headerName: t('Status'),
      width: 110,
      renderCell: ({ row }) => (
        <Label variant="soft" color={row.status === 'active' ? 'success' : 'default'}>
          {row.status === 'active' ? t('Active') : t('Inactive')}
        </Label>
      ),
    },
    {
      field: 'actions',
      type: 'actions',
      width: 60,
      getActions: ({ row }) =>
        [
          can('staff.manage') && (
            <GridActionsCellItem
              key="edit"
              showInMenu
              icon={<Iconify icon="solar:pen-bold" />}
              label={t('Edit')}
              onClick={() => setEditing(row)}
            />
          ),
          (can('staff.manage') || row.id === myStaffId) && (
            <GridActionsCellItem
              key="pin"
              showInMenu
              icon={<Iconify icon="solar:lock-password-bold" />}
              label={row.pin_set_at ? t('Change PIN') : t('Set PIN')}
              onClick={() => setPinFor(row)}
            />
          ),
          can('payroll.run') && (
            <GridActionsCellItem
              key="pay"
              showInMenu
              icon={<Iconify icon="solar:wad-of-money-bold" />}
              label={t('Pay & commission')}
              onClick={() => setPayFor(row)}
            />
          ),
          can('staff.manage') && !row.user_id && row.email && (
            <GridActionsCellItem
              key="invite"
              showInMenu
              icon={<Iconify icon="solar:letter-bold" />}
              label={t('Invite by email')}
              onClick={() => createLogin.mutate({ staffId: row.id, mode: 'invite', staff: row })}
            />
          ),
          can('staff.manage') && !row.user_id && (
            <GridActionsCellItem
              key="pin-login"
              showInMenu
              icon={<Iconify icon="solar:monitor-smartphone-bold" />}
              label={t('Allow PIN sign-in only')}
              onClick={() => createLogin.mutate({ staffId: row.id, mode: 'pin', staff: row })}
            />
          ),
          can('staff.delete') && row.id !== myStaffId && (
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
      <CustomBreadcrumbs
        heading={t('Staff')}
        links={[{ name: t('Dashboard'), href: paths.dashboard.root }, { name: t('Staff') }]}
        action={
          can('staff.manage') && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setEditing('new')}
            >
              {t('Add staff')}
            </Button>
          )
        }
        sx={{ mb: 3 }}
      />

      <StaffTabs sx={{ mb: 3 }} />

      <Card>
        <ListFilters
          table={table}
          searchPlaceholder={t('Search name, email or phone…')}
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
          rowHeight={64}
          disableRowSelectionOnClick
          disableColumnMenu
          onRowDoubleClick={({ row }) => can('staff.manage') && setEditing(row)}
          localeText={{
            ...gridLocaleText(),
            noRowsLabel: table.params.q ? t('No staff match your search') : t('No staff yet'),
          }}
          sx={{ border: 0 }}
        />
      </Card>

      {editing && (
        <StaffFormDialog
          staff={editing === 'new' ? null : editing}
          onClose={(saved) => {
            setEditing(null);
            if (editing === 'new' && saved && !saved.pin_set_at) setPinFor(saved);
          }}
        />
      )}

      {pinFor && (
        <SetPinDialog
          staff={pinFor}
          isSelf={pinFor.id === myStaffId}
          onClose={() => setPinFor(null)}
        />
      )}

      {payFor && <StaffPayDialog staff={payFor} onClose={() => setPayFor(null)} />}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={t('Delete {{name}}?', { name: deleting?.display_name })}
        content={t(
          'They can no longer sign in. Their sales and history stay, and an admin can restore them.'
        )}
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
    </DashboardContent>
  );
}
