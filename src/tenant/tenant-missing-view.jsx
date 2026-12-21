import { useState } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

import { hardware } from 'src/hardware';
import { CONFIG } from 'src/global-config';

import { Logo } from 'src/components/logo';

import { fetchTenantConfig, saveDeviceTenantConfig } from './tenant-config';

// ----------------------------------------------------------------------

const centered = {
  p: 3,
  gap: 2,
  minHeight: '100vh',
  display: 'flex',
  textAlign: 'center',
  alignItems: 'center',
  flexDirection: 'column',
  justifyContent: 'center',
};

/**
 * Shown when the app has no Supabase project to talk to.
 * Desktop app: the device setup (connect this till to a business by its web address).
 * Web: the deployment is missing its env vars.
 */
export function TenantMissingView() {
  if (hardware.capabilities.desktop) return <DeviceSetupView />;

  return (
    <Box sx={centered}>
      <Logo sx={{ width: 64, height: 64 }} />

      <Typography variant="h4">{CONFIG.appName} isn&apos;t connected yet</Typography>

      <Typography sx={{ color: 'text.secondary', maxWidth: 480 }}>
        This installation has no business database configured. Set <code>VITE_SUPABASE_URL</code>{' '}
        and <code>VITE_SUPABASE_ANON_KEY</code> (see <code>.env.example</code>) and reload.
      </Typography>
    </Box>
  );
}

// ----------------------------------------------------------------------

/**
 * First launch of the desktop app: type the business's web address, we read its
 * /tenant.json, the person confirms the business name, and the device keeps it.
 * Then the app reloads to the sign-in screen (register the till in Settings > Tills).
 */
export function DeviceSetupView() {
  const [address, setAddress] = useState('');
  const [found, setFound] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const look = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      setFound(await fetchTenantConfig(address));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const connect = () => {
    saveDeviceTenantConfig(found);
    window.location.replace('/');
  };

  return (
    <Box sx={centered}>
      <Logo sx={{ width: 64, height: 64 }} />

      <Typography variant="h4">Set up {CONFIG.appName} on this computer</Typography>

      <Card sx={{ p: 3, width: 1, maxWidth: 460, textAlign: 'left' }}>
        {found ? (
          <Stack spacing={2.5}>
            <Typography>
              Connect this computer to <strong>{found.name || found.address}</strong>?
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              From {found.address}. After connecting, sign in with a manager account and register
              this computer as a till in Settings &gt; Tills.
            </Typography>
            <Stack direction="row" spacing={1.5} justifyContent="flex-end">
              <Button color="inherit" onClick={() => setFound(null)}>
                Back
              </Button>
              <Button variant="contained" onClick={connect}>
                Connect
              </Button>
            </Stack>
          </Stack>
        ) : (
          <Stack component="form" spacing={2.5} onSubmit={look} noValidate>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              Type your business&apos;s {CONFIG.appName} web address: the one you open to sign in on
              the web.
            </Typography>
            <TextField
              autoFocus
              fullWidth
              label="Web address"
              placeholder="yourbusiness.shiftpos.app"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              slotProps={{
                htmlInput: { autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false },
              }}
            />
            {error && <Alert severity="error">{error}</Alert>}
            <Button
              type="submit"
              size="large"
              variant="contained"
              loading={busy}
              disabled={!address.trim()}
            >
              Continue
            </Button>
          </Stack>
        )}
      </Card>
    </Box>
  );
}
