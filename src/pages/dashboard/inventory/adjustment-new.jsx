import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { AdjustmentNewView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('inventory');
  return (
    <>
      <title>{`${t('Adjust stock')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="stock.adjust" hasContent>
        <AdjustmentNewView />
      </PermissionGuard>
    </>
  );
}
