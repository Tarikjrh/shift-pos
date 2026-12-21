import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { CommissionRulesView } from 'src/sections/payroll/view';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('staff');
  return (
    <>
      <title>{`${t('Commission rules')} | ${t('Staff')} - ${CONFIG.appName}`}</title>

      <PermissionGuard
        permission={['commissions.view_own', 'commissions.view_all', 'payroll.view', 'payroll.run']}
        hasContent
      >
        <CommissionRulesView />
      </PermissionGuard>
    </>
  );
}
