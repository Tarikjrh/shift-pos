import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { ExpenseListView } from 'src/sections/expense/view';
import { EXPENSE_PERMISSIONS } from 'src/sections/expense/expense-shared';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('expenses');
  return (
    <>
      <title>{`${t('Expenses')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission={EXPENSE_PERMISSIONS} hasContent>
        <ExpenseListView />
      </PermissionGuard>
    </>
  );
}
