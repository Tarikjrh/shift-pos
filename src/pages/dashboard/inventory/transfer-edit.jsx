import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';

import { TransferEditView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Edit transfer - ${CONFIG.appName}` };

export default function Page() {
  const { id } = useParams();

  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="stock.transfer" hasContent>
        <TransferEditView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
