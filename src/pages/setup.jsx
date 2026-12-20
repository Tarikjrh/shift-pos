import { CONFIG } from 'src/global-config';

import { SetupView } from 'src/sections/setup/view';

// ----------------------------------------------------------------------

const metadata = { title: `Set up your business - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <SetupView />
    </>
  );
}
