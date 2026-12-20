import { CONFIG } from 'src/global-config';

import { ProductListView } from 'src/sections/product/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Products - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="products.view" hasContent>
        <ProductListView />
      </PermissionGuard>
    </>
  );
}
