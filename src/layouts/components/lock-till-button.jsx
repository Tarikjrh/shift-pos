import { useCallback } from 'react';

import Tooltip from '@mui/material/Tooltip';
import IconButton from '@mui/material/IconButton';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { getTillDevice } from 'src/tenant';
import { useTranslate } from 'src/locales';
import { queryClient } from 'src/lib/query-client';

import { Iconify } from 'src/components/iconify';

import { signOut } from 'src/auth/context/supabase/action';

// ----------------------------------------------------------------------

/** On a registered till: sign out and go back to the "who's working?" screen. */
export function LockTillButton({ sx }) {
  const { t } = useTranslate('nav');
  const router = useRouter();

  const lock = useCallback(async () => {
    // Go to the (public) till screen first, then sign out there; signing out
    // first would let the auth guard bounce to the email sign-in page.
    router.replace(paths.till);
    await signOut();
    queryClient.clear();
  }, [router]);

  if (!getTillDevice()) return null;

  return (
    <Tooltip title={t('Lock the till (switch user)')}>
      <IconButton aria-label={t('Lock the till')} onClick={lock} sx={sx}>
        <Iconify icon="solar:lock-keyhole-bold-duotone" width={24} />
      </IconButton>
    </Tooltip>
  );
}
