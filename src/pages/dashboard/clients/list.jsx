import { CONFIG } from 'src/global-config';

import { ClientListView } from 'src/sections/client/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Clients - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="clients.view" hasContent>
        <ClientListView />
      </PermissionGuard>
    </>
  );
}
