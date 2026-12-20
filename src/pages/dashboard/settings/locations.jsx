import { CONFIG } from 'src/global-config';

import { SettingsLocationsView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

const metadata = { title: `Locations | Settings - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <SettingsLocationsView />
    </>
  );
}
