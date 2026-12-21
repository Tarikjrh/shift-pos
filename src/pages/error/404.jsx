import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { NotFoundView } from 'src/sections/error';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('auth');

  return (
    <>
      <title>{`${t('Page not found')} - ${CONFIG.appName}`}</title>

      <NotFoundView />
    </>
  );
}
