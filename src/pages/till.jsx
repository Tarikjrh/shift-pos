import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { TillLockView } from 'src/sections/till/view';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('nav');

  return (
    <>
      <title>{`${t('Till')} - ${CONFIG.appName}`}</title>

      <TillLockView />
    </>
  );
}
