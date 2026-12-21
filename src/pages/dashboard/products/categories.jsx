import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { CategoriesView } from 'src/sections/catalog/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('catalog');

  return (
    <>
      <title>{`${t('Categories')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="products.view" hasContent>
        <CategoriesView />
      </PermissionGuard>
    </>
  );
}
