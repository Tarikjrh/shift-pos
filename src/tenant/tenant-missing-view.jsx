import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

import { CONFIG } from 'src/global-config';

import { Logo } from 'src/components/logo';

// ----------------------------------------------------------------------

/**
 * Shown when the app has no Supabase project to talk to.
 * Web: the deployment is missing its env vars. Electron: the till isn't set up yet
 * (phase 6 replaces this with the device setup screen).
 */
export function TenantMissingView() {
  return (
    <Box
      sx={{
        p: 3,
        gap: 2,
        minHeight: '100vh',
        display: 'flex',
        textAlign: 'center',
        alignItems: 'center',
        flexDirection: 'column',
        justifyContent: 'center',
      }}
    >
      <Logo sx={{ width: 64, height: 64 }} />

      <Typography variant="h4">{CONFIG.appName} isn&apos;t connected yet</Typography>

      <Typography sx={{ color: 'text.secondary', maxWidth: 480 }}>
        This installation has no business database configured. Set <code>VITE_SUPABASE_URL</code>{' '}
        and <code>VITE_SUPABASE_ANON_KEY</code> (see <code>.env.example</code>) and reload.
      </Typography>
    </Box>
  );
}
