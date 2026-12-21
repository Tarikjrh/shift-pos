import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { ClientListView } from 'src/sections/client/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('clients');
  return (
    <>
      <title>{`${t('Clients')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="clients.view" hasContent>
        <ClientListView />
      </PermissionGuard>
    </>
  );
}
