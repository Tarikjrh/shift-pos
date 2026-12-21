import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { TimeView } from 'src/sections/payroll/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('staff');
  return (
    <>
      <title>{`${t('Time')} | ${t('Staff')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission={['time.manage', 'time.clock']} hasContent>
        <TimeView />
      </PermissionGuard>
    </>
  );
}
