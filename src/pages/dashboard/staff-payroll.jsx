import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { PayrollRunsView } from 'src/sections/payroll/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('staff');
  return (
    <>
      <title>{`${t('Payroll')} | ${t('Staff')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission={['payroll.view', 'payroll.run']} hasContent>
        <PayrollRunsView />
      </PermissionGuard>
    </>
  );
}
