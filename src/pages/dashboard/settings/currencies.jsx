import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SettingsCurrenciesView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('settings');

  return (
    <>
      <title>{`${t('Currencies & rates')} | ${t('Settings')} - ${CONFIG.appName}`}</title>

      <SettingsCurrenciesView />
    </>
  );
}
