import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { ProductListView } from 'src/sections/product/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('catalog');

  return (
    <>
      <title>{`${t('Products')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="products.view" hasContent>
        <ProductListView />
      </PermissionGuard>
    </>
  );
}
