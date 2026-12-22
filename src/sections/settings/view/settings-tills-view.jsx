import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Table from '@mui/material/Table';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Skeleton from '@mui/material/Skeleton';
import MenuItem from '@mui/material/MenuItem';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TextField from '@mui/material/TextField';
import CardHeader from '@mui/material/CardHeader';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import CardContent from '@mui/material/CardContent';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { fFromNow } from 'src/utils/format-time';

import { useTranslate } from 'src/locales';
import { getTillDevice, saveTillDevice, clearTillDevice } from 'src/tenant';
import {
  locationKeys,
  registerKeys,
  fetchLocations,
  registerDevice,
  updateRegister,
  fetchRegisters,
  getErrorMessage,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';

import { ApprovalCancelled, useManagerApproval } from 'src/sections/till/manager-approval';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

export function SettingsTillsView() {
  const { t } = useTranslate('settings');
  const queryClient = useQueryClient();
  const { can } = usePermissions();

  const [device, setDevice] = useState(getTillDevice());
  const [removing, setRemoving] = useState(null);

  const registers = useQuery({ queryKey: registerKeys.list, queryFn: fetchRegisters });
  const locations = useQuery({ queryKey: locationKeys.list, queryFn: fetchLocations });

  const remove = useMutation({
    mutationFn: (register) =>
      updateRegister({ id: register.id, deleted_at: new Date().toISOString() }),
    onSuccess: (_d, register) => {
      queryClient.invalidateQueries({ queryKey: registerKeys.all });
      if (device?.registerId === register.id) {
        clearTillDevice();
        setDevice(null);
      }
      toast.success(
        t('{{name}} removed. That device can no longer be used as a till.', { name: register.name })
      );
      setRemoving(null);
    },
  });

  const toggle = useMutation({
    mutationFn: (register) => updateRegister({ id: register.id, is_active: !register.is_active }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: registerKeys.all }),
  });

  if (registers.isPending) return <Skeleton variant="rounded" height={320} />;
  if (registers.error) return <Alert severity="error">{getErrorMessage(registers.error)}</Alert>;

  return (
    <Stack spacing={3}>
      <ThisDeviceCard
        device={device}
        locations={(locations.data ?? []).filter((l) => l.is_active && l.type === 'store')}
        onRegistered={(next) => {
          setDevice(next);
          queryClient.invalidateQueries({ queryKey: registerKeys.all });
        }}
        onForget={() => {
          clearTillDevice();
          setDevice(null);
          toast.success(t('This device is no longer a till'));
        }}
      />

      <Card>
        <CardHeader title={t('Tills')} subheader={t('Devices registered to sell at a location')} />
        <CardContent sx={{ px: 0, pb: '0 !important' }}>
          {registers.data.length === 0 ? (
            <Typography sx={{ px: 3, pb: 3, color: 'text.secondary' }}>
              {t('No tills yet.')}
            </Typography>
          ) : (
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>{t('Till')}</TableCell>
                  <TableCell>{t('Location')}</TableCell>
                  <TableCell>{t('Last used')}</TableCell>
                  <TableCell>{t('Status')}</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {registers.data.map((register) => (
                  <TableRow key={register.id}>
                    <TableCell>
                      <Typography variant="subtitle2">
                        {register.name}
                        {device?.registerId === register.id && (
                          <Label color="primary" sx={{ ml: 1 }}>
                            {t('This device')}
                          </Label>
                        )}
                      </Typography>
                    </TableCell>
                    <TableCell>{register.location_name}</TableCell>
                    <TableCell>
                      {register.last_seen_at ? fFromNow(register.last_seen_at) : t('Never')}
                    </TableCell>
                    <TableCell>
                      <Label
                        variant="soft"
                        color={register.is_active ? 'success' : 'default'}
                        onClick={() => can('registers.manage') && toggle.mutate(register)}
                        sx={{ cursor: can('registers.manage') ? 'pointer' : 'default' }}
                      >
                        {register.is_active ? t('Active') : t('Disabled')}
                      </Label>
                    </TableCell>
                    <TableCell align="right">
                      {can('registers.delete') && (
                        <IconButton
                          color="error"
                          aria-label={t('Remove {{name}}', { name: register.name })}
                          onClick={() => setRemoving(register)}
                        >
                          <Iconify icon="solar:trash-bin-trash-bold" />
                        </IconButton>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t('Remove {{name}}?', { name: removing?.name ?? '' })}
        content={t('That device stops working as a till right away. Its history is kept.')}
        action={
          <Button
            variant="contained"
            color="error"
            loading={remove.isPending}
            onClick={() => remove.mutate(removing)}
          >
            {t('Remove')}
          </Button>
        }
      />
    </Stack>
  );
}

// ----------------------------------------------------------------------

function ThisDeviceCard({ device, locations, onRegistered, onForget }) {
  const { t } = useTranslate('settings');
  const approval = useManagerApproval();

  const testApproval = async () => {
    try {
      const { approverName } = await approval.request(
        'sales.refund',
        t('Test: this is how refunds and big discounts will ask for a manager.')
      );
      toast.success(
        t('Approved by {{name}}. Manager PINs work on this till.', { name: approverName })
      );
    } catch (error) {
      if (!(error instanceof ApprovalCancelled)) toast.error(getErrorMessage(error));
    }
  };

  const [locationId, setLocationId] = useState('');
  const [name, setName] = useState('');

  const register = useMutation({
    mutationFn: () => registerDevice({ locationId, name: name.trim() }),
    onSuccess: ({ registerId, token }) => {
      const location = locations.find((l) => l.id === locationId);
      const next = {
        token,
        registerId,
        name: name.trim(),
        locationId,
        locationName: location?.name,
      };
      saveTillDevice(next);
      onRegistered(next);
      toast.success(t('This device is now the till “{{name}}”', { name: next.name }));
    },
  });

  if (device) {
    return (
      <Card>
        <CardHeader
          title={t('This device')}
          subheader={
            device.locationName
              ? t('Till “{{name}}” at {{location}}', {
                  name: device.name,
                  location: device.locationName,
                })
              : t('Till “{{name}}”', { name: device.name })
          }
        />
        <CardContent>
          <Box sx={{ gap: 1, display: 'flex', flexWrap: 'wrap' }}>
            <Button
              component={RouterLink}
              href={paths.till}
              variant="contained"
              startIcon={<Iconify icon="solar:lock-keyhole-bold" />}
            >
              {t('Open the till sign-in screen')}
            </Button>
            <Button
              variant="outlined"
              startIcon={<Iconify icon="solar:shield-user-bold-duotone" />}
              onClick={testApproval}
            >
              {t('Test a manager PIN')}
            </Button>
            <Button color="inherit" onClick={onForget}>
              {t('Stop using this device as a till')}
            </Button>
          </Box>
          {approval.dialog}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        title={t('Use this device as a till')}
        subheader={t('Staff will then sign in here by picking their name and entering their PIN')}
      />
      <CardContent>
        <Box
          component="form"
          onSubmit={(event) => {
            event.preventDefault();
            if (locationId && name.trim()) register.mutate();
          }}
          sx={{ gap: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start' }}
        >
          <TextField
            select
            label={t('Store')}
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            sx={{ minWidth: 200 }}
            helperText={locations.length ? ' ' : t('Add an active store in Locations first')}
          >
            {locations.map((l) => (
              <MenuItem key={l.id} value={l.id}>
                {l.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label={t('Till name')}
            placeholder={t('e.g. Front counter')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            helperText=" "
            sx={{ flex: 1, minWidth: 200 }}
          />
          <Button
            type="submit"
            size="large"
            variant="contained"
            disabled={!locationId || !name.trim()}
            loading={register.isPending}
            sx={{ mt: 0.5 }}
          >
            {t('Register this device')}
          </Button>
        </Box>
        <Divider sx={{ my: 2, borderStyle: 'dashed' }} />
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {t('Do this on the computer or tablet at the counter, signed in as a manager.')}
        </Typography>
      </CardContent>
    </Card>
  );
}
