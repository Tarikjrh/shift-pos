import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SettingsHardwareView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('settings');

  return (
    <>
      <title>{`${t('Hardware')} | ${t('Settings')} - ${CONFIG.appName}`}</title>

      <SettingsHardwareView />
    </>
  );
}
