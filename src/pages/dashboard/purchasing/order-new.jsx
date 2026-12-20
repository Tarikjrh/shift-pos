import { CONFIG } from 'src/global-config';

import { OrderEditView } from 'src/sections/purchasing/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `New purchase order - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="purchasing.manage" hasContent>
        <OrderEditView />
      </PermissionGuard>
    </>
  );
}
