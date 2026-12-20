import { CONFIG } from 'src/global-config';

import { SettingsCurrenciesView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

const metadata = { title: `Currencies & rates | Settings - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <SettingsCurrenciesView />
    </>
  );
}
