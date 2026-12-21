import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { ClientDetailView } from 'src/sections/client/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('clients');
  const { id } = useParams();

  return (
    <>
      <title>{`${t('Client')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="clients.view" hasContent>
        <ClientDetailView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
