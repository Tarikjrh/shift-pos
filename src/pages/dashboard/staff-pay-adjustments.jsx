import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { PayAdjustmentsView } from 'src/sections/payroll/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('staff');
  return (
    <>
      <title>{`${t('Bonuses, deductions & advances')} | ${t('Staff')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission={['payroll.view', 'payroll.run']} hasContent>
        <PayAdjustmentsView />
      </PermissionGuard>
    </>
  );
}
