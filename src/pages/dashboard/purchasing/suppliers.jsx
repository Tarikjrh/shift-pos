import { CONFIG } from 'src/global-config';

import { SupplierListView } from 'src/sections/purchasing/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Suppliers - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="purchasing.view" hasContent>
        <SupplierListView />
      </PermissionGuard>
    </>
  );
}
