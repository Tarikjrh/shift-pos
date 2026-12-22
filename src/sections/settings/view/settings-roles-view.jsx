import { useMemo, useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Grid from '@mui/material/Grid';
import List from '@mui/material/List';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Tooltip from '@mui/material/Tooltip';
import Checkbox from '@mui/material/Checkbox';
import Skeleton from '@mui/material/Skeleton';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ListItemText from '@mui/material/ListItemText';
import ListItemButton from '@mui/material/ListItemButton';
import InputAdornment from '@mui/material/InputAdornment';
import FormControlLabel from '@mui/material/FormControlLabel';

import { tKey, useTranslate } from 'src/locales';
import {
  roleKeys,
  createRole,
  deleteRole,
  fetchRoles,
  updateRole,
  getErrorMessage,
  fetchPermissionGroups,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

// permission groups (permissions.module); the permission texts come from the database
const MODULE_LABELS = {
  dashboard: tKey('Dashboard'),
  pos: tKey('Till (POS)'),
  sales: tKey('Sales'),
  clients: tKey('Clients'),
  products: tKey('Products & services'),
  stock: tKey('Stock'),
  purchasing: tKey('Purchasing'),
  staff: tKey('Staff & roles'),
  time: tKey('Time & commissions'),
  payroll: tKey('Payroll'),
  reports: tKey('Reports'),
  expenses: tKey('Expenses'),
  settings: tKey('Settings'),
  messaging: tKey('Messaging'),
};

const NEW_ROLE = {
  id: null,
  name: '',
  description: '',
  permissions: [],
  max_discount_percent: 0,
  is_system: false,
  key: null,
  staffCount: 0,
};

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

// ----------------------------------------------------------------------

export function SettingsRolesView() {
  const { t } = useTranslate('settings');
  const roles = useQuery({ queryKey: roleKeys.list, queryFn: fetchRoles });
  const groups = useQuery({ queryKey: roleKeys.permissions, queryFn: fetchPermissionGroups });

  const [selectedId, setSelectedId] = useState(null); // null = first role, 'new' = new role

  if (roles.isPending || groups.isPending) return <Skeleton variant="rounded" height={480} />;

  const error = roles.error ?? groups.error;
  if (error) return <Alert severity="error">{getErrorMessage(error)}</Alert>;

  const selected =
    selectedId === 'new'
      ? NEW_ROLE
      : (roles.data.find((r) => r.id === selectedId) ?? roles.data[0]);

  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, md: 4 }}>
        <Card>
          <Box sx={{ p: 2, display: 'flex', alignItems: 'center' }}>
            <Typography variant="subtitle1" sx={{ flex: 1 }}>
              {t('Roles')}
            </Typography>
            <Button
              size="small"
              startIcon={<Iconify icon="mingcute:add-line" />}
              onClick={() => setSelectedId('new')}
            >
              {t('New role')}
            </Button>
          </Box>
          <Divider />
          <List disablePadding>
            {selectedId === 'new' && (
              <ListItemButton selected>
                <ListItemText primary={t('New role')} secondary={t('Not saved yet')} />
              </ListItemButton>
            )}
            {roles.data.map((role) => (
              <ListItemButton
                key={role.id}
                selected={selectedId !== 'new' && selected?.id === role.id}
                onClick={() => setSelectedId(role.id)}
              >
                <ListItemText
                  primary={role.name}
                  secondary={`${t('{{count}} staff', { count: role.staffCount })} · ${
                    role.permissions.includes('*')
                      ? t('all permissions')
                      : t('{{count}} permissions', { count: role.permissions.length })
                  }`}
                />
                {role.is_system && (
                  <Label variant="soft" sx={{ ml: 1 }}>
                    {t('System')}
                  </Label>
                )}
              </ListItemButton>
            ))}
          </List>
        </Card>
      </Grid>

      <Grid size={{ xs: 12, md: 8 }}>
        {selected && (
          <RoleEditor
            key={selected.id ?? 'new'}
            role={selected}
            groups={groups.data}
            onSaved={(saved) => setSelectedId(saved.id)}
            onDeleted={() => setSelectedId(null)}
            onCancelNew={() => setSelectedId(null)}
          />
        )}
      </Grid>
    </Grid>
  );
}

// ----------------------------------------------------------------------

function RoleEditor({ role, groups, onSaved, onDeleted, onCancelNew }) {
  const { t } = useTranslate('settings');
  const queryClient = useQueryClient();
  const { can, permissions: myPermissions } = usePermissions();

  const isNew = !role.id;
  const isAdminRole = role.key === 'admin';
  const iHaveAll = myPermissions.includes('*');

  const [name, setName] = useState(role.name);
  const [nameTouched, setNameTouched] = useState(false);
  const [description, setDescription] = useState(role.description ?? '');
  const [maxDiscount, setMaxDiscount] = useState(String(role.max_discount_percent ?? 0));
  const [granted, setGranted] = useState(role.permissions);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setGranted(role.permissions);
  }, [role.permissions]);

  const discount = Number(maxDiscount);
  const discountValid = maxDiscount !== '' && discount >= 0 && discount <= 100;

  const isDirty =
    isNew ||
    name !== role.name ||
    description !== (role.description ?? '') ||
    discount !== Number(role.max_discount_percent) ||
    !sameSet(granted, role.permissions);

  // You can only grant what you have yourself (the database enforces this too).
  const canGrant = (key) => iHaveAll || can(key);

  const toggle = (key) =>
    setGranted((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  const toggleGroup = (group, checked) => {
    const keys = group.permissions.map((p) => p.key).filter(canGrant);
    setGranted((prev) =>
      checked ? [...new Set([...prev, ...keys])] : prev.filter((k) => !keys.includes(k))
    );
  };

  const save = useMutation({
    mutationFn: () => {
      const values = {
        name: name.trim(),
        description: description.trim() || null,
        max_discount_percent: discount,
        ...(!isAdminRole && { permissions: granted }),
      };
      return isNew ? createRole(values) : updateRole({ id: role.id, ...values });
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: roleKeys.all });
      toast.success(
        t('{{name}} saved. People with this role get the change when they next sign in.', {
          name: saved.name,
        })
      );
      onSaved(saved);
    },
  });

  const remove = useMutation({
    mutationFn: () => deleteRole(role.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: roleKeys.all });
      toast.success(t('{{name}} deleted', { name: role.name }));
      setConfirmDelete(false);
      onDeleted();
    },
  });

  const grantedCount = useMemo(
    () => (isAdminRole ? t('All') : granted.filter((k) => k !== '*').length),
    [granted, isAdminRole, t]
  );

  return (
    <Card sx={{ p: 3 }}>
      <Stack spacing={3}>
        <Box sx={{ gap: 2, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' } }}>
          <TextField
            label={t('Role name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={nameTouched && !name.trim()}
            onBlur={() => setNameTouched(true)}
            helperText={
              isAdminRole
                ? t('System role: always has every permission')
                : role.is_system
                  ? t('System role: you can rename it and change its permissions')
                  : ' '
            }
          />
          <TextField
            label={t('Max discount without approval')}
            value={maxDiscount}
            onChange={(e) => setMaxDiscount(e.target.value.replace(/[^\d.]/g, ''))}
            error={!discountValid}
            helperText={t('Above this, a manager PIN is needed')}
            slotProps={{
              input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
              htmlInput: { inputMode: 'decimal' },
            }}
          />
        </Box>
        <TextField
          label={t('Description')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          multiline
        />

        <Box>
          <Typography variant="subtitle1">
            {t('Permissions ({{number}})', { number: grantedCount })}
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {isAdminRole
              ? t('The Admin role always has every permission.')
              : t(
                  'Greyed-out permissions are ones you don’t have yourself, so you can’t give them.'
                )}
          </Typography>
        </Box>

        {!isAdminRole &&
          groups.map((group) => {
            const keys = group.permissions.map((p) => p.key);
            const on = keys.filter((k) => granted.includes(k)).length;
            return (
              <Box key={group.module}>
                <FormControlLabel
                  label={
                    <Typography variant="subtitle2">
                      {MODULE_LABELS[group.module] ? t(MODULE_LABELS[group.module]) : group.module}
                    </Typography>
                  }
                  control={
                    <Checkbox
                      checked={on === keys.length}
                      indeterminate={on > 0 && on < keys.length}
                      onChange={(e) => toggleGroup(group, e.target.checked)}
                    />
                  }
                />
                <Box
                  sx={{
                    pl: 4,
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                  }}
                >
                  {group.permissions.map((permission) => {
                    const allowed = canGrant(permission.key);
                    const control = (
                      <FormControlLabel
                        key={permission.key}
                        disabled={!allowed}
                        label={<Typography variant="body2">{permission.description}</Typography>}
                        control={
                          <Checkbox
                            size="small"
                            checked={granted.includes(permission.key)}
                            onChange={() => toggle(permission.key)}
                          />
                        }
                      />
                    );
                    return allowed ? (
                      control
                    ) : (
                      <Tooltip
                        key={permission.key}
                        title={t('You don’t have this permission yourself')}
                      >
                        <span>{control}</span>
                      </Tooltip>
                    );
                  })}
                </Box>
              </Box>
            );
          })}

        <Divider sx={{ borderStyle: 'dashed' }} />

        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          {!isNew && !role.is_system && can('roles.delete') && (
            <Tooltip title={role.staffCount ? t('Move its staff to another role first') : ''}>
              <span>
                <Button
                  color="error"
                  disabled={role.staffCount > 0}
                  startIcon={<Iconify icon="solar:trash-bin-trash-bold" />}
                  onClick={() => setConfirmDelete(true)}
                >
                  {t('Delete role')}
                </Button>
              </span>
            </Tooltip>
          )}
          <Box sx={{ flex: 1 }} />
          {isNew && <Button onClick={onCancelNew}>{t('Cancel')}</Button>}
          {!isNew && (
            <Button
              disabled={!isDirty}
              onClick={() => {
                setName(role.name);
                setDescription(role.description ?? '');
                setMaxDiscount(String(role.max_discount_percent ?? 0));
                setGranted(role.permissions);
              }}
            >
              {t('Discard')}
            </Button>
          )}
          <Button
            variant="contained"
            disabled={!isDirty || !name.trim() || !discountValid}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            {isNew ? t('Create role') : t('Save role')}
          </Button>
        </Box>
      </Stack>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={t('Delete {{name}}?', { name: role.name })}
        content={t(
          'It can’t be assigned anymore. It stays in the history, and an admin can restore it.'
        )}
        action={
          <Button
            variant="contained"
            color="error"
            loading={remove.isPending}
            onClick={() => remove.mutate()}
          >
            {t('Delete')}
          </Button>
        }
      />
    </Card>
  );
}
