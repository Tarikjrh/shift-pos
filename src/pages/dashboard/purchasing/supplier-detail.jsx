import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';

import { SupplierDetailView } from 'src/sections/purchasing/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Supplier - ${CONFIG.appName}` };

export default function Page() {
  const { id } = useParams();

  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="purchasing.view" hasContent>
        <SupplierDetailView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
