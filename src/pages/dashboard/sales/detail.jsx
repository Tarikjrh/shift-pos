import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';

import { SaleDetailView } from 'src/sections/sale/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Sale - ${CONFIG.appName}` };

export default function Page() {
  const { id } = useParams();

  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission={['sales.view_all', 'sales.view_own', 'pos.sell']} hasContent>
        <SaleDetailView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
