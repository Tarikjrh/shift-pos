import { CONFIG } from 'src/global-config';

import { ReturnListView } from 'src/sections/purchasing/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Returns to suppliers - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="purchasing.view" hasContent>
        <ReturnListView />
      </PermissionGuard>
    </>
  );
}
