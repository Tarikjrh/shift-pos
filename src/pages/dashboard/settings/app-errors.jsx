import { CONFIG } from 'src/global-config';

import { SettingsAppErrorsView } from 'src/sections/settings/view';

// ----------------------------------------------------------------------

const metadata = { title: `App errors | Settings - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <SettingsAppErrorsView />
    </>
  );
}
