import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { BrandsView } from 'src/sections/catalog/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('catalog');

  return (
    <>
      <title>{`${t('Brands')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="products.view" hasContent>
        <BrandsView />
      </PermissionGuard>
    </>
  );
}
