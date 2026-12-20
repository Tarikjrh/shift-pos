import { CONFIG } from 'src/global-config';

import { TransferListView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Transfers - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="stock.view" hasContent>
        <TransferListView />
      </PermissionGuard>
    </>
  );
}
