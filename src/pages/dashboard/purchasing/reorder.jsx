import { CONFIG } from 'src/global-config';

import { ReorderView } from 'src/sections/purchasing/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Reorder - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="purchasing.manage" hasContent>
        <ReorderView />
      </PermissionGuard>
    </>
  );
}
