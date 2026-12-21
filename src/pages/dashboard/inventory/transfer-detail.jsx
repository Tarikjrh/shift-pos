import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { TransferDetailView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('inventory');
  const { id } = useParams();

  return (
    <>
      <title>{`${t('Transfer')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="stock.view" hasContent>
        <TransferDetailView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
