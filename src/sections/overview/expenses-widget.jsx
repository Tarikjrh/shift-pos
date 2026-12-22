import { useQuery } from '@tanstack/react-query';

import { paths } from 'src/routes/paths';

import { useCurrencies } from 'src/hooks';
import { useTranslate } from 'src/locales';
import { expenseKeys, fetchExpenseSummary } from 'src/api';

import { usePermissions } from 'src/auth/hooks';

import { ListRow, ListWidget } from './overview-widgets';

// ----------------------------------------------------------------------

/** Expenses this month (vs last month), what is unpaid / overdue, and the top categories. */
export function ExpensesWidget({ locationId }) {
  const { t } = useTranslate('expenses');
  const { canAny } = usePermissions();
  const { format, base } = useCurrencies();

  const query = useQuery({
    queryKey: expenseKeys.summary(locationId),
    queryFn: () => fetchExpenseSummary(locationId),
    refetchInterval: 5 * 60_000,
  });
  const data = query.data;
  const money = (v) => format(v, base?.code ?? data?.currency);
  const category = (path) =>
    String(path)
      .split(' › ')
      .map((name) => t(name))
      .join(' › ');
  const canReports = canAny(['reports.view', 'reports.financial']);

  return (
    <ListWidget
      title={t('Expenses this month')}
      subheader={
        data
          ? t('{{amount}} · last month {{last}}', {
              amount: money(data.this_month),
              last: money(data.last_month),
            })
          : ' '
      }
      href={
        canReports
          ? paths.dashboard.reports.report('expenses_by_category')
          : paths.dashboard.expenses.root
      }
      linkLabel={canReports ? t('Expense reports') : t('Expenses')}
      empty={query.isPending ? '…' : t('No expenses this month.')}
    >
      {data && Number(data.overdue.count) > 0 && (
        <ListRow
          primary={t('Overdue')}
          secondary={t('{{count}} expenses past their due date', {
            count: Number(data.overdue.count),
          })}
          value={money(data.overdue.amount)}
          label={t('Overdue')}
          labelColor="error"
        />
      )}
      {data && Number(data.unpaid.count) > 0 && (
        <ListRow
          primary={t('Unpaid')}
          secondary={t('{{count}} expenses to pay', { count: Number(data.unpaid.count) })}
          value={money(data.unpaid.amount)}
          label={t('Unpaid')}
          labelColor="warning"
        />
      )}
      {(data?.top_categories ?? []).map((c) => (
        <ListRow key={c.category} primary={category(c.category)} value={money(c.amount)} />
      ))}
    </ListWidget>
  );
}
