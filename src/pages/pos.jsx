import { CONFIG } from 'src/global-config';

import { PosView } from 'src/sections/pos/view';

// ----------------------------------------------------------------------

const metadata = { title: `Till - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PosView />
    </>
  );
}
