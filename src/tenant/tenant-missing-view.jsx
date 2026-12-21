// i18n-namespace: auth
// (react-i18next directly: src/lib/supabase imports this file through src/tenant, keep it light)
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

import { hardware } from 'src/hardware';
import { tKey } from 'src/locales/t-key';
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
 * The setup errors come in English from tenant-address.js / tenant-config.js / the Electron main
 * process (import-free code): translated here by matching the known texts.
 */
const SETUP_ERRORS = [
  [/^Enter your business's web address\.$/, tKey('Enter your business’s web address.')],
  [/^A web address has no spaces\.$/, tKey('A web address has no spaces.')],
  [/^Enter a web address, like (\S+)\.$/, tKey('Enter a web address, like {{example}}.')],
  [/^That is not a valid web address\.$/, tKey('That is not a valid web address.')],
  [/^The address must start with https:\/\/$/, tKey('The address must start with https://')],
  [/^Enter the full address, like (\S+)\.$/, tKey('Enter the full address, like {{example}}.')],
  [
    /^That address is not set up for Shift POS\.$/,
    tKey('That address is not set up for Shift POS.'),
  ],
  [
    /^No Shift POS business was found at (\S+)\.$/,
    tKey('No Shift POS business was found at {{address}}.'),
  ],
  [
    /^Could not reach (\S+)\. Check the address and the internet\.$/,
    tKey('Could not reach {{address}}. Check the address and the internet.'),
  ],
];

function translateSetupError(message, t) {
  for (const [pattern, key] of SETUP_ERRORS) {
    const match = pattern.exec(message);
    if (match) return t(key, { example: match[1], address: match[1] });
  }
  return message;
}

// ----------------------------------------------------------------------

/**
 * Shown when the app has no Supabase project to talk to.
 * Desktop app: the device setup (connect this till to a business by its web address).
 * Web: the deployment is missing its env vars.
 */
export function TenantMissingView() {
  const { t } = useTranslation('auth');

  if (hardware.capabilities.desktop) return <DeviceSetupView />;

  return (
    <Box sx={centered}>
      <Logo sx={{ width: 64, height: 64 }} />

      <Typography variant="h4">
        {t('{{app}} isn’t connected yet', { app: CONFIG.appName })}
      </Typography>

      <Typography sx={{ color: 'text.secondary', maxWidth: 480 }} dir="auto">
        {t(
          'This installation has no business database configured. Set {{url}} and {{key}} (see {{example}}) and reload.',
          { url: 'VITE_SUPABASE_URL', key: 'VITE_SUPABASE_ANON_KEY', example: '.env.example' }
        )}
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
  const { t } = useTranslation('auth');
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
      setError(translateSetupError(e.message, t));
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

      <Typography variant="h4">
        {t('Set up {{app}} on this computer', { app: CONFIG.appName })}
      </Typography>

      <Card sx={{ p: 3, width: 1, maxWidth: 460, textAlign: 'left' }}>
        {found ? (
          <Stack spacing={2.5}>
            <Typography>
              {t('Connect this computer to {{business}}?', {
                business: found.name || found.address,
              })}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {t(
                'From {{address}}. After connecting, sign in with a manager account and register this computer as a till in Settings > Tills.',
                { address: found.address }
              )}
            </Typography>
            <Stack direction="row" spacing={1.5} justifyContent="flex-end">
              <Button color="inherit" onClick={() => setFound(null)}>
                {t('Back')}
              </Button>
              <Button variant="contained" onClick={connect}>
                {t('Connect')}
              </Button>
            </Stack>
          </Stack>
        ) : (
          <Stack component="form" spacing={2.5} onSubmit={look} noValidate>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {t(
                'Type your business’s {{app}} web address: the one you open to sign in on the web.',
                { app: CONFIG.appName }
              )}
            </Typography>
            <TextField
              autoFocus
              fullWidth
              label={t('Web address')}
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
              {t('Continue')}
            </Button>
          </Stack>
        )}
      </Card>
    </Box>
  );
}
