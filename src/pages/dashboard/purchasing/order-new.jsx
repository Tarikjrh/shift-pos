import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { OrderEditView } from 'src/sections/purchasing/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('purchasing');
  return (
    <>
      <title>{`${t('New purchase order')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="purchasing.manage" hasContent>
        <OrderEditView />
      </PermissionGuard>
    </>
  );
}
