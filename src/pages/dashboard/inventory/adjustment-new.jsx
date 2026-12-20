import { CONFIG } from 'src/global-config';

import { AdjustmentNewView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Adjust stock - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="stock.adjust" hasContent>
        <AdjustmentNewView />
      </PermissionGuard>
    </>
  );
}
