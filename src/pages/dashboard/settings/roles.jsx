import { CONFIG } from 'src/global-config';

import { SettingsRolesView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

const metadata = { title: `Roles & permissions | Settings - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <SettingsRolesView />
    </>
  );
}
