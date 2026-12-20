import { CONFIG } from 'src/global-config';

import { SettingsTaxesView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

const metadata = { title: `Taxes | Settings - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <SettingsTaxesView />
    </>
  );
}
