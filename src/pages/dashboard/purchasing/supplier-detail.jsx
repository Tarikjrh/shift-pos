import { useParams } from 'src/routes/hooks';

import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { SupplierDetailView } from 'src/sections/purchasing/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('purchasing');
  const { id } = useParams();

  return (
    <>
      <title>{`${t('Supplier')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="purchasing.view" hasContent>
        <SupplierDetailView key={id} id={id} />
      </PermissionGuard>
    </>
  );
}
