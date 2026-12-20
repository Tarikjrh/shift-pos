import { CONFIG } from 'src/global-config';

import { AdjustmentListView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Stock adjustments - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="stock.view" hasContent>
        <AdjustmentListView />
      </PermissionGuard>
    </>
  );
}
