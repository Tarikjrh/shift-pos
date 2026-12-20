import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';

import { CountDetailView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Stock count - ${CONFIG.appName}` };

export default function Page() {
  const { id } = useParams();

  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission={['stock.view', 'stock.count']} hasContent>
        <CountDetailView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
