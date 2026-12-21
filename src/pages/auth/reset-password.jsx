import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SupabaseResetPasswordView } from 'src/auth/view/supabase';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('auth');

  return (
    <>
      <title>{`${t('Reset password')} - ${CONFIG.appName}`}</title>

      <SupabaseResetPasswordView />
    </>
  );
}
