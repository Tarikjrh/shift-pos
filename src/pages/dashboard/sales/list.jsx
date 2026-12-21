import { CONFIG } from 'src/global-config';

import { SaleListView } from 'src/sections/sale/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Sales - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission={['sales.view_all', 'sales.view_own']} hasContent>
        <SaleListView />
      </PermissionGuard>
    </>
  );
}
