import { CONFIG } from 'src/global-config';

import { SettingsBusinessView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

const metadata = { title: `Business & branding | Settings - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <SettingsBusinessView />
    </>
  );
}
