import { CONFIG } from 'src/global-config';

import { MovementListView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Stock movements - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="stock.view" hasContent>
        <MovementListView />
      </PermissionGuard>
    </>
  );
}
