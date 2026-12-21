import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SettingsAppErrorsView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('settings');

  return (
    <>
      <title>{`${t('App errors')} | ${t('Settings')} - ${CONFIG.appName}`}</title>

      <SettingsAppErrorsView />
    </>
  );
}
