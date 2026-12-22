import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Skeleton from '@mui/material/Skeleton';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';

import { fShortenNumber } from 'src/utils/format-number';

import { getErrorMessage } from 'src/api';
import { useTranslate } from 'src/locales';

import { Chart, useChart } from 'src/components/chart';

import { chartData } from './report-utils';
import { useReportFormat } from './report-format';

// ----------------------------------------------------------------------

/**
 * The report's chart (time series, top 10 or donut) from rows fetched for it.
 * formatY: (value) -> text for tooltips (money in the base currency, hours, counts…).
 */
export function ReportChart({ def, query, group, formatY }) {
  const { t } = useTranslate('reports');
  const { formatValue } = useReportFormat({ group });
  const chart = def.chart;
  // x values shown as the table shows them (payment methods, statuses translated)
  const xColumn = def.columns.find((c) => c.key === (chart.x ?? 'label'));
  const formatX =
    ['method', 'status', 'expense_category'].includes(xColumn?.type) || xColumn?.empty
      ? (x) => formatValue(xColumn, null, x)
      : undefined;
  const data = chartData(def, query.data?.rows ?? [], { group, t, formatX });
  const horizontal = !!chart.horizontal;
  const empty = !data.series.some((s) => s.data.some((v) => (Array.isArray(v) ? v[1] : v)));

  const donut = chart.kind === 'donut';
  const xaxis =
    chart.kind === 'rate'
      ? { type: 'datetime' }
      : {
          categories: data.categories,
          labels: horizontal
            ? { formatter: (v) => fShortenNumber(v) }
            : { hideOverlappingLabels: true },
          ...(data.categories.length > 31 && { tickAmount: 12 }),
        };

  const options = useChart({
    chart: { stacked: !!chart.stacked },
    plotOptions: {
      bar: { horizontal, columnWidth: '46%', barHeight: '60%', borderRadius: 3 },
      ...(donut && {
        pie: {
          donut: { labels: { show: true, total: { formatter: (w) => formatTotal(w, formatY) } } },
        },
      }),
    },
    ...(donut && { labels: data.categories }),
    legend: { show: data.series.length > 1 || donut || chart.kind === 'rate' },
    ...(!donut && { xaxis }),
    ...(!donut && {
      yaxis: horizontal
        ? { labels: { maxWidth: 220 } }
        : { labels: { formatter: (v) => fShortenNumber(v) } },
    }),
    stroke:
      chart.kind === 'rate'
        ? { width: 2.5, curve: 'stepline' }
        : { width: chart.type === 'bar' || donut ? 0 : 2.5 },
    tooltip: { y: { formatter: (v) => formatY(v) } },
  });

  const type = chart.kind === 'donut' ? 'donut' : chart.type;
  const series = chart.kind === 'donut' ? (data.series[0]?.data ?? []) : data.series;
  const height = horizontal ? Math.max(220, data.categories.length * 34 + 60) : 320;

  return (
    <Card sx={{ mb: 3 }}>
      <CardHeader
        title={
          chart.kind === 'top' && data.categories.length
            ? t('Top {{number}}', { number: data.categories.length })
            : t('Chart')
        }
        subheader={chart.series.map((s) => t(s.label)).join(' · ')}
      />
      <Box sx={{ p: 2.5, pt: 1 }}>
        {query.error && <Alert severity="error">{getErrorMessage(query.error)}</Alert>}
        {query.isPending && <Skeleton variant="rounded" height={280} />}
        {query.isSuccess && empty && (
          <Typography variant="body2" sx={{ color: 'text.secondary', py: 6, textAlign: 'center' }}>
            {t('Nothing to chart for these filters.')}
          </Typography>
        )}
        {query.isSuccess && !empty && (
          <Chart
            type={type}
            series={series}
            options={options}
            sx={{ height, ...(chart.kind === 'donut' && { maxWidth: 420, mx: 'auto' }) }}
          />
        )}
      </Box>
    </Card>
  );
}

function formatTotal(w, formatY) {
  const sum = (w?.globals?.seriesTotals ?? []).reduce((a, b) => a + b, 0);
  return formatY(sum);
}
