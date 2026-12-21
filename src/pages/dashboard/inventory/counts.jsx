import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { CountListView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('inventory');
  return (
    <>
      <title>{`${t('Stock counts')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission={['stock.view', 'stock.count']} hasContent>
        <CountListView />
      </PermissionGuard>
    </>
  );
}
