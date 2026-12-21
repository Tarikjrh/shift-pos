import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { OrderListView } from 'src/sections/purchasing/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('purchasing');
  return (
    <>
      <title>{`${t('Purchase orders')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="purchasing.view" hasContent>
        <OrderListView />
      </PermissionGuard>
    </>
  );
}
