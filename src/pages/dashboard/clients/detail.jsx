import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';

import { ClientDetailView } from 'src/sections/client/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

const metadata = { title: `Client - ${CONFIG.appName}` };

export default function Page() {
  const { id } = useParams();

  return (
    <>
      <title>{metadata.title}</title>

      <PermissionGuard permission="clients.view" hasContent>
        <ClientDetailView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
