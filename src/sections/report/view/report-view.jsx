import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import { DataGrid } from '@mui/x-data-grid';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';

import { downloadText } from 'src/utils/csv';

import { DashboardContent } from 'src/layouts/dashboard';
import { useTranslate, gridLocaleText } from 'src/locales';
import { useCurrencies, useServerTable, useWorkingLocation } from 'src/hooks';
import {
  reportKeys,
  fetchReport,
  expenseKeys,
  businessKeys,
  categoryKeys,
  fetchBusiness,
  fetchReportCsv,
  getErrorMessage,
  fetchCategoryTree,
  fetchAvailableReports,
  fetchExpenseCategories,
} from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { ListFilters, ListFiltersResult } from 'src/components/list-filters';

import { locationFilterDef } from 'src/sections/inventory/stock-utils';
import { buildCategoryTree } from 'src/sections/expense/expense-utils';
import {
  useStaffOptions,
  staffOptionLabel,
  CustomPeriodFields,
} from 'src/sections/payroll/payroll-shared';

import { usePermissions } from 'src/auth/hooks';

import { ReportChart } from '../report-chart';
import { isNumeric, useReportFormat } from '../report-format';
import {
  totalKeys,
  csvColumns,
  totalValue,
  chartParams,
  sortFieldOf,
  serverFilters,
  reportFileName,
  visibleColumns,
  describeFilters,
} from '../report-utils';
import {
  DAYS_OPTIONS,
  DEFAULT_DAYS,
  REPORT_GROUPS,
  REPORT_PERIODS,
  DEFAULT_PERIOD,
  REPORTS_BY_KEY,
  REPORT_GROUPINGS,
  REPORT_FILTER_KEYS,
} from '../report-defs';

// ----------------------------------------------------------------------

const PDF_LIMIT = 5000;

export function ReportView({ reportKey }) {
  const { t } = useTranslate('reports');
  const def = REPORTS_BY_KEY[reportKey];
  if (!def) {
    return (
      <DashboardContent>
        <Alert severity="warning">{t('There is no such report.')}</Alert>
      </DashboardContent>
    );
  }
  return <Report def={def} />;
}

function Report({ def }) {
  const { t } = useTranslate('reports');
  const { canAny } = usePermissions();
  const working = useWorkingLocation();
  const { currencies } = useCurrencies();
  const uses = (f) => def.filters.includes(f);

  const columns = visibleColumns(def, {
    canCost: canAny(['products.view_cost', 'reports.financial']),
    canPurchaseCost: canAny(['products.view_cost', 'purchasing.manage', 'reports.financial']),
  });

  const available = useQuery({ queryKey: reportKeys.available, queryFn: fetchAvailableReports });
  const allowed = !!available.data?.includes(def.key);
  const staff = useStaffOptions(uses('staff'));
  const categories = useQuery({
    queryKey: categoryKeys.tree,
    queryFn: fetchCategoryTree,
    enabled: uses('category'),
  });
  const expenseCategories = useQuery({
    queryKey: expenseKeys.categories,
    queryFn: fetchExpenseCategories,
    enabled: uses('expense_category'),
  });
  const expenseTree = buildCategoryTree(expenseCategories.data ?? [], (name) =>
    t(name, { ns: 'expenses' })
  );
  const business = useQuery({ queryKey: businessKeys.detail, queryFn: fetchBusiness });
  const [exporting, setExporting] = useState(null);

  const toServer = (filters) =>
    serverFilters(def, filters, { workingLocationId: working.locationId });

  const table = useServerTable({
    queryKey: (params) => reportKeys.run(def.key, { ...params, working: working.locationId }),
    fetcher: async (params) => {
      const filters = toServer(params.filters);
      if (!filters) return { rows: [], total: 0, totals: {} };
      const offset = params.page * params.pageSize;
      const result = await fetchReport(def.key, {
        filters,
        sort: params.sort?.field ? sortFieldOf(def, params.sort.field) : undefined,
        desc: params.sort?.direction === 'desc',
        offset,
        limit: params.pageSize,
        totals: totalKeys(columns),
      });
      return {
        ...result,
        rows: result.rows.map((r, i) => ({
          ...r,
          id: r.key ? String(r.key) : `row-${offset + i}`,
        })),
      };
    },
    defaultPageSize: 50,
    filterKeys: REPORT_FILTER_KEYS,
    enabled: allowed && !working.isPending,
  });

  const filters = toServer(table.filters);
  const group = filters?.group ?? 'day';
  const { formatValue, renderValue } = useReportFormat({ group });
  // the PDF stays in English for now (its font has no Arabic)
  const pdfFormat = useReportFormat({ group, english: true });

  const chartQueryParams = chartParams(def, filters);
  const chart = useQuery({
    queryKey: reportKeys.chart(def.key, chartQueryParams),
    queryFn: () => fetchReport(def.key, chartQueryParams),
    enabled: allowed && !working.isPending && !!chartQueryParams,
  });

  // ---- filters --------------------------------------------------------
  const filterDefs = [
    uses('period') && {
      key: 'period',
      label: t('Period'),
      allLabel: t(REPORT_PERIODS[DEFAULT_PERIOD]),
      showAllLabel: true,
      minWidth: 160,
      options: Object.entries(REPORT_PERIODS)
        .filter(([value]) => value !== DEFAULT_PERIOD)
        .map(([value, label]) => ({ value, label: t(label) })),
    },
    uses('group') && {
      key: 'group',
      label: t('Show'),
      allLabel: t(REPORT_GROUPINGS.day),
      showAllLabel: true,
      minWidth: 130,
      options: [
        { value: 'week', label: t(REPORT_GROUPINGS.week) },
        { value: 'month', label: t(REPORT_GROUPINGS.month) },
      ],
    },
    uses('location') &&
      locationFilterDef({ locations: working.locations, working: working.location }),
    uses('staff') &&
      staff.data && {
        key: 'staff',
        label: t('Staff'),
        allLabel: t('Everyone'),
        minWidth: 170,
        options: staff.data.map((st) => ({ value: st.id, label: staffOptionLabel(st) })),
      },
    uses('category') && {
      key: 'category',
      label: t('Category'),
      allLabel: t('All categories'),
      minWidth: 180,
      options: (categories.data ?? []).map((c) => ({ value: c.id, label: c.name, depth: c.depth })),
    },
    uses('expense_category') && {
      key: 'expense_category',
      label: t('Category'),
      allLabel: t('All categories'),
      minWidth: 180,
      options: expenseTree.map((c) => ({
        value: c.id,
        label: t(c.name, { ns: 'expenses' }),
        depth: c.depth,
      })),
    },
    uses('currency') && {
      key: 'currency',
      label: t('Currency'),
      allLabel: t('All currencies'),
      minWidth: 140,
      options: currencies.map((c) => ({ value: c.code, label: c.code })),
    },
    uses('days') && {
      key: 'days',
      label: def.key === 'dead_stock' ? t('No sale for') : t('No visit for'),
      allLabel: t('{{count}} days', { count: DEFAULT_DAYS[def.key] ?? 60 }),
      showAllLabel: true,
      minWidth: 140,
      options: DAYS_OPTIONS.filter((d) => d !== DEFAULT_DAYS[def.key]).map((d) => ({
        value: String(d),
        label: t('{{count}} days', { count: d }),
      })),
    },
  ].filter(Boolean);
  const chipDefs = [
    ...filterDefs,
    { key: 'from', label: t('From') },
    { key: 'to', label: t('To') },
  ];

  // ---- exports --------------------------------------------------------
  const names = () => {
    const location = working.locations.find((l) => l.id === filters?.location_id);
    return {
      location: location?.name,
      staff: staff.data?.find((st) => st.id === filters?.staff_id)?.display_name,
      category:
        categories.data?.find((c) => c.id === filters?.category_id)?.path ??
        buildCategoryTree(expenseCategories.data ?? []).find(
          (c) => c.id === filters?.expense_category_id
        )?.path,
    };
  };
  const sortParams = () => ({
    sort: table.params.sort?.field ? sortFieldOf(def, table.params.sort.field) : undefined,
    desc: table.params.sort?.direction === 'desc',
  });

  const exportCsv = async () => {
    setExporting('csv');
    try {
      const text = await fetchReportCsv(def.key, {
        filters,
        ...sortParams(),
        columns: csvColumns(columns, t),
      });
      downloadText(`${reportFileName(def, filters)}.csv`, text);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setExporting(null);
    }
  };

  const exportPdf = async () => {
    setExporting('pdf');
    try {
      const [result, { downloadReportPdf }] = await Promise.all([
        fetchReport(def.key, {
          filters,
          ...sortParams(),
          limit: PDF_LIMIT,
          totals: totalKeys(columns),
        }),
        import('../report-pdf'),
      ]);
      const hasTotals = columns.some((c) => c.total || c.ratio);
      await downloadReportPdf(
        {
          business: business.data,
          title: def.title,
          subtitle: `${describeFilters(filters, names())} · amounts in ${pdfFormat.base?.code ?? 'the base currency'} unless shown`,
          columns,
          numeric: columns.map(isNumeric),
          rows: result.rows.map((row) => columns.map((c) => pdfFormat.formatValue(c, row))),
          totals: hasTotals
            ? columns.map((c, i) => {
                const value = totalValue(c, result.totals);
                if (value !== null) return pdfFormat.formatValue(c, {}, value);
                return i === 0 ? 'Total' : '';
              })
            : null,
          truncated: result.total > result.rows.length,
        },
        reportFileName(def, filters)
      );
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setExporting(null);
    }
  };

  // ---- grid -----------------------------------------------------------
  const gridColumns = columns.map((c) => ({
    field: c.key,
    headerName: t(c.label),
    flex: c.flex ?? (isNumeric(c) ? 0.7 : 1),
    minWidth: c.type === 'datetime' ? 160 : isNumeric(c) ? 110 : 130,
    align: isNumeric(c) ? 'right' : 'left',
    headerAlign: isNumeric(c) ? 'right' : 'left',
    sortable: c.sortable !== false,
    renderCell: ({ row }) => renderValue(c, row),
  }));

  const totals = table.data?.totals ?? {};
  const totalItems = columns
    .map((c) => ({ column: c, value: totalValue(c, totals) }))
    .filter((item) => item.value !== null);

  const groupTitle = REPORT_GROUPS.find((g) => g.key === def.group)?.title;

  return (
    <DashboardContent maxWidth={false}>
      <CustomBreadcrumbs
        heading={t(def.title)}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Reports'), href: paths.dashboard.reports.root },
          { name: groupTitle && t(groupTitle) },
        ]}
        action={
          allowed && (
            <Stack direction="row" spacing={1}>
              <Button
                variant="outlined"
                loading={exporting === 'csv'}
                disabled={!filters || !!exporting}
                startIcon={<Iconify icon="solar:export-bold" />}
                onClick={exportCsv}
              >
                CSV
              </Button>
              <Button
                variant="outlined"
                loading={exporting === 'pdf'}
                disabled={!filters || !!exporting}
                startIcon={<Iconify icon="solar:file-text-bold" />}
                onClick={exportPdf}
              >
                PDF
              </Button>
            </Stack>
          )
        }
        sx={{ mb: 2 }}
      />
      {def.description && (
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 3, maxWidth: 820 }}>
          {t(def.description)}
        </Typography>
      )}

      {available.isSuccess && !allowed && (
        <Alert severity="warning">{t('You don’t have access to this report.')}</Alert>
      )}

      {allowed && (
        <>
          <Card sx={{ mb: 3 }}>
            <ListFilters table={table} filters={filterDefs}>
              <CustomPeriodFields table={table} />
            </ListFilters>
            <ListFiltersResult table={table} filters={chipDefs} />
            {uses('period') && !filters && (
              <Alert severity="info" sx={{ mx: 2.5, mb: 2.5 }}>
                {t('Pick a start and an end date.')}
              </Alert>
            )}
          </Card>

          {def.chart && filters && (
            <ReportChart
              def={def}
              query={chart}
              group={group}
              formatY={(v) =>
                formatValue(
                  columns.find((c) => c.key === def.chart.series[0].key) ?? { type: 'qty' },
                  {},
                  v
                )
              }
            />
          )}

          <Card>
            {table.error && (
              <Alert severity="error" sx={{ m: 2.5 }}>
                {getErrorMessage(table.error)}
              </Alert>
            )}
            <DataGrid
              {...table.gridProps}
              pageSizeOptions={[25, 50, 100]}
              columns={gridColumns}
              autoHeight
              density="compact"
              getRowHeight={() => 'auto'}
              disableRowSelectionOnClick
              disableColumnMenu
              localeText={{ ...gridLocaleText(), noRowsLabel: t('Nothing for these filters') }}
              sx={{
                border: 0,
                '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', py: 0.75 },
              }}
            />
            {totalItems.length > 0 && (
              <Box
                sx={{
                  px: 2.5,
                  py: 2,
                  gap: 3,
                  display: 'flex',
                  flexWrap: 'wrap',
                  borderTop: (theme) => `dashed 1px ${theme.vars.palette.divider}`,
                }}
              >
                <Typography variant="subtitle2">
                  {t('Totals ({{count}} rows)', { count: table.total })}
                </Typography>
                {totalItems.map(({ column, value }) => (
                  <Box key={column.key} sx={{ typography: 'body2' }}>
                    <Box component="span" sx={{ color: 'text.secondary' }}>
                      {t('{{label}}:', { label: t(column.label) })}{' '}
                    </Box>
                    <strong>{formatValue(column, {}, value)}</strong>
                  </Box>
                ))}
              </Box>
            )}
          </Card>
        </>
      )}
    </DashboardContent>
  );
}
