import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SupabaseSignInView } from 'src/auth/view/supabase';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('auth');

  return (
    <>
      <title>{`${t('Sign in')} - ${CONFIG.appName}`}</title>

      <SupabaseSignInView />
    </>
  );
}
