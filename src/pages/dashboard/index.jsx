import { CONFIG } from 'src/global-config';

import { BlankView } from 'src/sections/blank/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Dashboard - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="dashboard.view" hasContent>
        <BlankView title="Dashboard" description="Sales overview widgets land here in phase 9." />
      </PermissionGuard>
    </>
  );
}
