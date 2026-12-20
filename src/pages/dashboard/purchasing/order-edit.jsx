import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';

import { OrderEditView } from 'src/sections/purchasing/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Edit purchase order - ${CONFIG.appName}` };

export default function Page() {
  const { id } = useParams();

  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="purchasing.manage" hasContent>
        <OrderEditView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
