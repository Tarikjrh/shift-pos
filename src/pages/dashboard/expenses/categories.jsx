import { CONFIG } from 'src/global-config';
import { useTranslate } from 'src/locales';

import { ExpenseCategoriesView } from 'src/sections/expense/view';
import { EXPENSE_PERMISSIONS } from 'src/sections/expense/expense-shared';

import { PermissionGuard } from 'src/auth/guard';

// ----------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslate('expenses');
  return (
    <>
      <title>{`${t('Expense categories')} - ${CONFIG.appName}`}</title>

      <PermissionGuard permission={EXPENSE_PERMISSIONS} hasContent>
        <ExpenseCategoriesView />
      </PermissionGuard>
    </>
  );
}
