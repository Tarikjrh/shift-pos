import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SettingsTillsView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('settings');

  return (
    <>
      <title>{`${t('Tills')} | ${t('Settings')} - ${CONFIG.appName}`}</title>

      <SettingsTillsView />
    </>
  );
}
