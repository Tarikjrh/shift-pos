import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SettingsLocationsView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('settings');

  return (
    <>
      <title>{`${t('Locations')} | ${t('Settings')} - ${CONFIG.appName}`}</title>

      <SettingsLocationsView />
    </>
  );
}
