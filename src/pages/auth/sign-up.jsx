import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SupabaseSignUpView } from 'src/auth/view/supabase';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('auth');

  return (
    <>
      <title>{`${t('Create the owner account')} - ${CONFIG.appName}`}</title>

      <SupabaseSignUpView />
    </>
  );
}
