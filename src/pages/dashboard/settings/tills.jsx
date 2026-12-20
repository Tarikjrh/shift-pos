import { CONFIG } from 'src/global-config';

import { SettingsTillsView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

const metadata = { title: `Tills | Settings - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <SettingsTillsView />
    </>
  );
}
