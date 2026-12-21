import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { AdjustmentListView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('inventory');
  return (
    <>
      <title>{`${t('Stock adjustments')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="stock.view" hasContent>
        <AdjustmentListView />
      </PermissionGuard>
    </>
  );
}
