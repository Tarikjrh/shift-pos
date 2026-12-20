import { Navigate } from 'react-router';

import { paths } from 'src/routes/paths';

import { CONFIG } from 'src/global-config';

import { StockListView } from 'src/sections/inventory/view';

import { usePermissions } from 'src/auth/hooks';
import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Stock - ${CONFIG.appName}` };

export default function Page() {
  const { can } = usePermissions();

  // people who only count stock land on their counts
  if (!can('stock.view') && can('stock.count')) {
    return <Navigate to={paths.dashboard.inventory.counts} replace />;
  }

  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="stock.view" hasContent>
        <StockListView />
      </PermissionGuard>
    </>
  );
}
