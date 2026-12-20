import { CONFIG } from 'src/global-config';

import { BrandsView } from 'src/sections/catalog/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Brands - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="products.view" hasContent>
        <BrandsView />
      </PermissionGuard>
    </>
  );
}
