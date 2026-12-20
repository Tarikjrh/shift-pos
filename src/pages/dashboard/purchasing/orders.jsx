import { CONFIG } from 'src/global-config';

import { OrderListView } from 'src/sections/purchasing/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Purchase orders - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="purchasing.view" hasContent>
        <OrderListView />
      </PermissionGuard>
    </>
  );
}
