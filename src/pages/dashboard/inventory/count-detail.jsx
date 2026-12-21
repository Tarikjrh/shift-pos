import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { CountDetailView } from 'src/sections/inventory/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('inventory');
  const { id } = useParams();

  return (
    <>
      <title>{`${t('Stock count')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission={['stock.view', 'stock.count']} hasContent>
        <CountDetailView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
