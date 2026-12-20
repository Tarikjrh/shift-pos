import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import InputAdornment from '@mui/material/InputAdornment';
import { DataGrid, GridActionsCellItem } from '@mui/x-data-grid';

import { paths } from 'src/routes/paths';

import { useServerTable } from 'src/hooks';
import { DashboardContent } from 'src/layouts/dashboard';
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

import { usePermissions } from 'src/auth/hooks';

import { StaffTabs } from '../staff-tabs';
import { SetPinDialog } from '../set-pin-dialog';
import { StaffFormDialog } from '../staff-form-dialog';

// ----------------------------------------------------------------------

const DEFAULT_SORT = { field: 'display_name', direction: 'asc' };

export function StaffListView() {
  const queryClient = useQueryClient();
  const { can, staffId: myStaffId } = usePermissions();

  const [editing, setEditing] = useState(null); // null | 'new' | staff
  const [pinFor, setPinFor] = useState(null);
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
          ? `Invite sent to ${staff.email}`
          : `${staff.display_name} can now sign in at tills with their PIN`
      );
    },
  });

  const remove = useMutation({
    mutationFn: (staff) => deleteStaff(staff.id),
    onSuccess: (_d, staff) => {
      queryClient.invalidateQueries({ queryKey: staffKeys.all });
      queryClient.invalidateQueries({ queryKey: roleKeys.all });
      toast.success(`${staff.display_name} deleted`);
      setDeleting(null);
    },
  });

  const columns = [
    {
      field: 'display_name',
      headerName: 'Name',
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
                  (you)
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
      headerName: 'Role',
      flex: 0.8,
      minWidth: 120,
      sortable: false,
      valueGetter: (_v, row) => row.role?.name,
    },
    {
      field: 'locations',
      headerName: 'Locations',
      flex: 1,
      minWidth: 160,
      sortable: false,
      valueGetter: (_v, row) =>
        row.all_locations || row.role?.permissions?.includes('*')
          ? 'All locations'
          : row.location_ids.map((id) => locationName[id] ?? '…').join(', '),
    },
    {
      field: 'access',
      headerName: 'Sign-in',
      flex: 0.9,
      minWidth: 150,
      sortable: false,
      renderCell: ({ row }) => (
        <Box sx={{ gap: 0.5, display: 'flex', alignItems: 'center', height: 1, flexWrap: 'wrap' }}>
          <Label variant="soft" color={row.user_id ? 'success' : 'default'}>
            {row.user_id ? 'Login' : 'No login'}
          </Label>
          <Label variant="soft" color={row.pin_set_at ? 'info' : 'default'}>
            {row.pin_set_at ? 'PIN' : 'No PIN'}
          </Label>
        </Box>
      ),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 110,
      renderCell: ({ row }) => (
        <Label variant="soft" color={row.status === 'active' ? 'success' : 'default'}>
          {row.status === 'active' ? 'Active' : 'Inactive'}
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
              label="Edit"
              onClick={() => setEditing(row)}
            />
          ),
          (can('staff.manage') || row.id === myStaffId) && (
            <GridActionsCellItem
              key="pin"
              showInMenu
              icon={<Iconify icon="solar:lock-password-bold" />}
              label={row.pin_set_at ? 'Change PIN' : 'Set PIN'}
              onClick={() => setPinFor(row)}
            />
          ),
          can('staff.manage') && !row.user_id && row.email && (
            <GridActionsCellItem
              key="invite"
              showInMenu
              icon={<Iconify icon="solar:letter-bold" />}
              label="Invite by email"
              onClick={() => createLogin.mutate({ staffId: row.id, mode: 'invite', staff: row })}
            />
          ),
          can('staff.manage') && !row.user_id && (
            <GridActionsCellItem
              key="pin-login"
              showInMenu
              icon={<Iconify icon="solar:monitor-smartphone-bold" />}
              label="Allow PIN sign-in only"
              onClick={() => createLogin.mutate({ staffId: row.id, mode: 'pin', staff: row })}
            />
          ),
          can('staff.delete') && row.id !== myStaffId && (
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
      <CustomBreadcrumbs
        heading="Staff"
        links={[{ name: 'Dashboard', href: paths.dashboard.root }, { name: 'Staff' }]}
        action={
          can('staff.manage') && (
            <Button
              variant="contained"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setEditing('new')}
            >
              Add staff
            </Button>
          )
        }
        sx={{ mb: 3 }}
      />

      <StaffTabs sx={{ mb: 3 }} />

      <Card>
        <Box sx={{ p: 2.5, gap: 2, display: 'flex', flexWrap: 'wrap' }}>
          <TextField
            value={table.search}
            onChange={(e) => table.setSearch(e.target.value)}
            placeholder="Search name, email or phone…"
            sx={{ flex: 1, minWidth: 220 }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Iconify icon="eva:search-fill" sx={{ color: 'text.disabled' }} />
                  </InputAdornment>
                ),
              },
            }}
          />
          <TextField
            select
            label="Role"
            value={table.filters.role ?? ''}
            onChange={(e) => table.setFilter('role', e.target.value)}
            sx={{ minWidth: 160 }}
          >
            <MenuItem value="">All roles</MenuItem>
            {(roles.data ?? []).map((r) => (
              <MenuItem key={r.id} value={r.id}>
                {r.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Status"
            value={table.filters.status ?? ''}
            onChange={(e) => table.setFilter('status', e.target.value)}
            sx={{ minWidth: 140 }}
          >
            <MenuItem value="">Any status</MenuItem>
            <MenuItem value="active">Active</MenuItem>
            <MenuItem value="inactive">Inactive</MenuItem>
          </TextField>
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
          rowHeight={64}
          disableRowSelectionOnClick
          disableColumnMenu
          onRowDoubleClick={({ row }) => can('staff.manage') && setEditing(row)}
          localeText={{
            noRowsLabel: table.params.q ? 'No staff match your search' : 'No staff yet',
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

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.display_name}?`}
        content="They can no longer sign in. Their sales and history stay, and an admin can restore them."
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
    </DashboardContent>
  );
}
