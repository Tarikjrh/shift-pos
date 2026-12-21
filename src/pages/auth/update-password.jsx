import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SupabaseUpdatePasswordView } from 'src/auth/view/supabase';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('auth');

  return (
    <>
      <title>{`${t('Update password')} - ${CONFIG.appName}`}</title>

      <SupabaseUpdatePasswordView />
    </>
  );
}
