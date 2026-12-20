import { CONFIG } from 'src/global-config';

import { ReturnNewView } from 'src/sections/purchasing/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Return to supplier - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="purchasing.manage" hasContent>
        <ReturnNewView />
      </PermissionGuard>
    </>
  );
}
