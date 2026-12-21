import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SettingsRolesView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('settings');

  return (
    <>
      <title>{`${t('Roles & permissions')} | ${t('Settings')} - ${CONFIG.appName}`}</title>

      <SettingsRolesView />
    </>
  );
}
