import { CONFIG } from 'src/global-config';

import { CategoriesView } from 'src/sections/catalog/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Categories - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="products.view" hasContent>
        <CategoriesView />
      </PermissionGuard>
    </>
  );
}
