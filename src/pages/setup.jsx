import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SetupView } from 'src/sections/setup/view';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('settings');

  return (
    <>
      <title>{`${t('Set up your business')} - ${CONFIG.appName}`}</title>

      <SetupView />
    </>
  );
}
