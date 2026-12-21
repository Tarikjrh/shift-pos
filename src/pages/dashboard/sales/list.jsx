import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SaleListView } from 'src/sections/sale/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('sales');

  return (
    <>
      <title>{`${t('Sales')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission={['sales.view_all', 'sales.view_own']} hasContent>
        <SaleListView />
      </PermissionGuard>
    </>
  );
}
