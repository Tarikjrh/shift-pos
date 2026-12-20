import { CONFIG } from 'src/global-config';

import { TillLockView } from 'src/sections/till/view';

// ----------------------------------------------------------------------

const metadata = { title: `Till - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <TillLockView />
    </>
  );
}
