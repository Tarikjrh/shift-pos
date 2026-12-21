import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { StaffSignInsView } from 'src/sections/staff/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('staff');
  return (
    <>
      <title>{`${t('Sign-ins')} | ${t('Staff')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission="audit.view" hasContent>
        <StaffSignInsView />
      </PermissionGuard>
    </>
  );
}
