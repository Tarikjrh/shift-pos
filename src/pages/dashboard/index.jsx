import { CONFIG } from 'src/global-config';

import { OverviewView } from 'src/sections/overview/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Dashboard - ${CONFIG.appName}` };

export default function Page() {
  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="dashboard.view" hasContent>
        <OverviewView />
      </PermissionGuard>
    </>
  );
}
