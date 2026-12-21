import { paths } from 'src/routes/paths';

import { useTranslate } from 'src/locales';
import { EmailInboxIcon } from 'src/assets/icons';

import { FormHead } from '../../components/form-head';
import { FormReturnLink } from '../../components/form-return-link';

// ----------------------------------------------------------------------

export function SupabaseVerifyView() {
  const { t } = useTranslate('auth');

  return (
    <>
      <FormHead
        icon={<EmailInboxIcon />}
        title={t('Check your email')}
        description={t('We’ve sent you an email with a link. Open it to continue.')}
      />

      <FormReturnLink href={paths.auth.signIn} sx={{ mt: 0 }} />
    </>
  );
}
