import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';

import { OrderDetailView } from 'src/sections/purchasing/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Purchase order - ${CONFIG.appName}` };

export default function Page() {
  const { id } = useParams();

  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="purchasing.view" hasContent>
        <OrderDetailView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
