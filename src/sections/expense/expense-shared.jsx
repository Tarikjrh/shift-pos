import { useMemo, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';

import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';
import { usePathname } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { tKey, useTranslate } from 'src/locales';
import { useCurrencies, useWorkingLocation } from 'src/hooks';
import { expenseKeys, fetchSupplierOptions, fetchExpenseCategories } from 'src/api';

import { Label } from 'src/components/label';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { usePermissions } from 'src/auth/hooks';

import { displayStatus, EXPENSE_STATUSES, buildCategoryTree } from './expense-utils';

// ----------------------------------------------------------------------

export const EXPENSE_PERMISSIONS = ['expenses.view', 'expenses.manage'];

const P = paths.dashboard.expenses;

const TABS = [
  { label: tKey('Expenses'), href: P.root, match: (path) => path === P.root },
  { label: tKey('Recurring'), href: P.recurring },
  { label: tKey('Categories'), href: P.categories },
];

/** "Expenses" heading + tabs. */
export function ExpenseHeader({ title, links = [], action }) {
  const { t } = useTranslate('expenses');
  const pathname = usePathname();
  const current = TABS.find((tab) =>
    tab.match ? tab.match(pathname) : pathname.startsWith(tab.href)
  );

  return (
    <>
      <CustomBreadcrumbs
        heading={title ?? t('Expenses')}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Expenses'), href: P.root },
          ...links,
        ]}
        action={action}
        sx={{ mb: 3 }}
      />
      <Tabs value={current?.href ?? false} variant="scrollable" sx={{ mb: 3 }}>
        {TABS.map((tab) => (
          <Tab
            key={tab.href}
            component={RouterLink}
            href={tab.href}
            value={tab.href}
            label={t(tab.label)}
          />
        ))}
      </Tabs>
    </>
  );
}

/**
 * Expense categories in tree order, the seeded names in the reader's language:
 * { tree, active (for pickers), byId, isPending, error, label(name) }.
 */
export function useExpenseCategories() {
  const { t } = useTranslate('expenses');
  const query = useQuery({
    queryKey: expenseKeys.categories,
    queryFn: fetchExpenseCategories,
    staleTime: 60_000,
  });
  const label = useCallback((name) => (name ? t(name) : ''), [t]);

  return useMemo(() => {
    const tree = buildCategoryTree(query.data ?? [], label);
    return {
      tree,
      active: tree.filter((c) => c.is_active),
      byId: Object.fromEntries(tree.map((c) => [c.id, c])),
      isPending: query.isPending,
      error: query.error,
      label,
    };
  }, [query.data, query.isPending, query.error, label]);
}

/** Suppliers to pick as the payee (empty without purchasing rights). */
export function useSupplierOptions() {
  const { can } = usePermissions();
  return useQuery({
    queryKey: ['expenses', 'supplier-options'],
    queryFn: fetchSupplierOptions,
    enabled: can('purchasing.view'),
    staleTime: 5 * 60_000,
  });
}

/**
 * Locations an expense can belong to: the ones I work at, and the whole business (null)
 * when I work at every location. [{ value: id | '', label }]
 */
export function useExpenseLocations() {
  const { t } = useTranslate('expenses');
  const { locationIds } = usePermissions();
  const working = useWorkingLocation();
  const allLocations = locationIds.includes('*');

  return useMemo(
    () => ({
      allLocations,
      working,
      options: [
        ...working.locations.map((l) => ({ value: l.id, label: l.name })),
        ...(allLocations ? [{ value: '', label: t('Whole business') }] : []),
      ],
    }),
    [allLocations, working, t]
  );
}

export function ExpenseStatusLabel({ row }) {
  const { t } = useTranslate('expenses');
  const status = displayStatus(row);
  const def = EXPENSE_STATUSES[status];
  return (
    <Label variant="soft" color={def?.color ?? 'default'}>
      {def ? t(def.label) : status}
    </Label>
  );
}

/** The amount in its currency, with the base amount under it when they differ. */
export function ExpenseAmount({ amount, currency, baseAmount, align = 'end' }) {
  const { format, base } = useCurrencies();
  return (
    <Typography variant="body2" component="div" sx={{ textAlign: align }}>
      {format(amount, currency)}
      {base && currency !== base.code && baseAmount != null && (
        <Typography
          component="span"
          variant="caption"
          sx={{ display: 'block', color: 'text.secondary' }}
        >
          {format(baseAmount, base.code)}
        </Typography>
      )}
    </Typography>
  );
}
