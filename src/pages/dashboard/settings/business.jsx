import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SettingsBusinessView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('settings');

  return (
    <>
      <title>{`${t('Business & branding')} | ${t('Settings')} - ${CONFIG.appName}`}</title>

      <SettingsBusinessView />
    </>
  );
}
