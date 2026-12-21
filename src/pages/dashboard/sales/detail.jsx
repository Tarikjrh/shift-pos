import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SaleDetailView } from 'src/sections/sale/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('sales');
  const { id } = useParams();

  return (
    <>
      <title>{`${t('Sale')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission={['sales.view_all', 'sales.view_own', 'pos.sell']} hasContent>
        <SaleDetailView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
