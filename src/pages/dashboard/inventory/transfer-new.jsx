import { CONFIG } from 'src/global-config';

import { TransferEditView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `New transfer - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="stock.transfer" hasContent>
        <TransferEditView />
      </PermissionGuard>
    </>
  );
}
