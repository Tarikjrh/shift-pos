import { CONFIG } from 'src/global-config';

import { SettingsHardwareView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

const metadata = { title: `Hardware | Settings - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <SettingsHardwareView />
    </>
  );
}
