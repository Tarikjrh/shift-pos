import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { ReturnListView } from 'src/sections/purchasing/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('purchasing');
  return (
    <>
      <title>{`${t('Returns to suppliers')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="purchasing.view" hasContent>
        <ReturnListView />
      </PermissionGuard>
    </>
  );
}
