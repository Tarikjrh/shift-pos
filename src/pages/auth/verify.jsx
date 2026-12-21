import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SupabaseVerifyView } from 'src/auth/view/supabase';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('auth');

  return (
    <>
      <title>{`${t('Check your email')} - ${CONFIG.appName}`}</title>

      <SupabaseVerifyView />
    </>
  );
}
