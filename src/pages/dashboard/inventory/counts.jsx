import { CONFIG } from 'src/global-config';

import { CountListView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Stock counts - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission={['stock.view', 'stock.count']} hasContent>
        <CountListView />
      </PermissionGuard>
    </>
  );
}
