import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';

import { TransferDetailView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Transfer - ${CONFIG.appName}` };

export default function Page() {
  const { id } = useParams();

  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="stock.view" hasContent>
        <TransferDetailView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
