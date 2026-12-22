import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';

import Grid from '@mui/material/Grid';
import Alert from '@mui/material/Alert';
import MenuItem from '@mui/material/MenuItem';
import Skeleton from '@mui/material/Skeleton';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';

import { fFromNow, fDateTime } from 'src/utils/format-time';

import { tKey, useTranslate } from 'src/locales';
import { DashboardContent } from 'src/layouts/dashboard';
import { useCurrencies, useWorkingLocation } from 'src/hooks';
import { reportKeys, fetchDashboard, getErrorMessage } from 'src/api';

import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { formatQty } from 'src/sections/inventory/stock-utils';

import { usePermissions } from 'src/auth/hooks';

import { ExpensesWidget } from '../expenses-widget';
import { ListRow, ListWidget, ChartWidget, SummaryWidget } from '../overview-widgets';
import { daysChart, hoursChart, averageTicket, percentChange } from '../overview-utils';

// ----------------------------------------------------------------------

const STOCK_STATUS = {
  low: { label: tKey('Low'), color: 'warning' },
  out: { label: tKey('Out of stock'), color: 'error' },
  negative: { label: tKey('Below zero'), color: 'error' },
};

export function OverviewView() {
  const { t } = useTranslate('reports');
  const [searchParams, setSearchParams] = useSearchParams();
  const working = useWorkingLocation();
  const { format, base } = useCurrencies();
  const { can, canAny } = usePermissions();
  const canReports = canAny(['reports.view', 'reports.financial']);

  const allLocations = searchParams.get('location') === 'all' || !working.locationId;
  const locationId = allLocations ? null : working.locationId;

  const query = useQuery({
    queryKey: reportKeys.dashboard(locationId),
    queryFn: () => fetchDashboard(locationId),
    enabled: !working.isPending,
    refetchInterval: 60_000,
  });
  const data = query.data;
  const money = (v) => format(v, base?.code ?? data?.currency);

  const sales = data?.sales;
  const today = sales?.today;

  return (
    <DashboardContent maxWidth="xl">
      <CustomBreadcrumbs
        heading={t('Dashboard')}
        links={[{ name: allLocations ? t('All your locations') : (working.location?.name ?? '') }]}
        action={
          working.locations.length > 1 && (
            <TextField
              select
              size="small"
              label={t('Showing')}
              value={allLocations ? 'all' : 'working'}
              onChange={(e) =>
                setSearchParams(e.target.value === 'all' ? { location: 'all' } : {}, {
                  replace: true,
                })
              }
              sx={{ minWidth: 220 }}
            >
              {working.locationId && (
                <MenuItem value="working">
                  {t('Working location · {{name}}', { name: working.location?.name })}
                </MenuItem>
              )}
              <MenuItem value="all">{t('All your locations')}</MenuItem>
            </TextField>
          )
        }
        sx={{ mb: 3 }}
      />

      {query.error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {getErrorMessage(query.error)}
        </Alert>
      )}

      {query.isPending && (
        <Grid container spacing={3}>
          {[0, 1, 2, 3].map((i) => (
            <Grid key={i} size={{ xs: 12, sm: 6, md: 3 }}>
              <Skeleton variant="rounded" height={130} />
            </Grid>
          ))}
          <Grid size={12}>
            <Skeleton variant="rounded" height={320} />
          </Grid>
        </Grid>
      )}

      {data && (
        <Grid container spacing={3}>
          {today && (
            <>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <SummaryWidget
                  title={t('Net sales today')}
                  value={money(today.net)}
                  change={percentChange(today.net, sales.yesterday.net)}
                  caption={t('vs yesterday ({{amount}})', { amount: money(sales.yesterday.net) })}
                  icon="solar:wad-of-money-bold"
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <SummaryWidget
                  title={t('Sales today')}
                  value={formatQty(today.sales)}
                  caption={`${t('{{count}} items', { count: Number(today.items) || 0 })} · ${t(
                    'yesterday: {{count}} sales',
                    { count: Number(sales.yesterday.sales) || 0 }
                  )}`}
                  icon="solar:cart-3-bold"
                  color="info"
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <SummaryWidget
                  title={t('Average sale')}
                  value={money(averageTicket(today.net, today.sales))}
                  caption={t('Discounts given: {{amount}}', { amount: money(today.discounts) })}
                  icon="solar:bill-list-bold-duotone"
                  color="success"
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <SummaryWidget
                  title={t('Refunds today')}
                  value={money(data.refunds_today?.total ?? 0)}
                  caption={t('{{count}} refunds', {
                    count: Number(data.refunds_today?.count) || 0,
                  })}
                  icon="solar:reply-bold"
                  color="warning"
                />
              </Grid>

              <Grid size={{ xs: 12, md: 8 }}>
                <ChartWidget
                  title={t('Net sales, last 14 days')}
                  subheader={t('Voided sales left out; refunds taken off the day of the sale')}
                  chart={{ ...daysChart(sales.days), type: 'bar' }}
                  formatY={money}
                />
              </Grid>
            </>
          )}

          <Grid size={{ xs: 12, md: today ? 4 : 6 }}>
            <ListWidget
              title={t('Exchange rates')}
              subheader={t('Per 1 {{currency}}', { currency: data.currency })}
              href={
                canAny(['rates.manage', 'currencies.manage'])
                  ? paths.dashboard.settings.currencies
                  : null
              }
              linkLabel={t('Set rates')}
              empty={t('Only the base currency is active.')}
            >
              {(data.rates ?? []).map((r) => (
                <ListRow
                  key={r.code}
                  primary={r.code}
                  secondary={
                    !r.effective_from
                      ? t('No rate set yet')
                      : r.set_by
                        ? t('Set {{when}} by {{name}}', {
                            when: fFromNow(r.effective_from),
                            name: r.set_by,
                          })
                        : t('Set {{when}}', { when: fFromNow(r.effective_from) })
                  }
                  value={r.rate ? formatQty(r.rate) : '—'}
                />
              ))}
            </ListWidget>
          </Grid>

          {today && (
            <Grid size={{ xs: 12, md: 6 }}>
              <ChartWidget
                title={t('Today by hour')}
                subheader={t('Business time zone')}
                chart={{ ...hoursChart(sales.hours), type: 'bar' }}
                formatY={money}
                height={260}
              />
            </Grid>
          )}

          {data.top_sellers && (
            <Grid size={{ xs: 12, md: 6 }}>
              <ListWidget
                title={t('Top sellers')}
                subheader={t('Last 7 days, net of refunds')}
                href={canReports ? paths.dashboard.reports.report('sales_by_variant') : null}
                linkLabel={t('Sales by item')}
                empty={t('No sales in the last 7 days.')}
              >
                {data.top_sellers.map((seller, i) => (
                  <ListRow
                    key={seller.variant_id}
                    primary={`${i + 1}. ${seller.label}`}
                    secondary={
                      seller.product_type === 'service'
                        ? t('{{qty}} sold · service', { qty: formatQty(seller.quantity) })
                        : t('{{qty}} sold', { qty: formatQty(seller.quantity) })
                    }
                    value={money(seller.net)}
                  />
                ))}
              </ListWidget>
            </Grid>
          )}

          {data.tills && (
            <Grid size={{ xs: 12, md: data.low_stock ? 7 : 12 }}>
              <ListWidget
                title={t('Tills')}
                subheader={t('Open: {{open}} of {{total}}', {
                  open: data.tills.filter((till) => till.session_id).length,
                  total: data.tills.length,
                })}
                href={canAny(['registers.manage']) ? paths.dashboard.settings.tills : null}
                linkLabel={t('Manage tills')}
                empty={t('No tills registered here yet.')}
              >
                {data.tills.map((till) => (
                  <ListRow
                    key={till.register_id}
                    primary={`${till.register} · ${till.location}`}
                    secondary={till.session_id ? tillSession(t, till) : t('Closed')}
                    value={
                      till.session_id && till.net !== null && till.net !== undefined
                        ? money(till.net)
                        : undefined
                    }
                    label={till.session_id ? t('Open') : t('Closed')}
                    labelColor={till.session_id ? 'success' : 'default'}
                  />
                ))}
              </ListWidget>
            </Grid>
          )}

          {data.low_stock && (
            <Grid size={{ xs: 12, md: data.tills ? 5 : 12 }}>
              <ListWidget
                title={t('Low stock')}
                subheader={t('{{count}} items at or under the reorder point', {
                  count: Number(data.low_stock.count) || 0,
                })}
                href={
                  canReports
                    ? paths.dashboard.reports.report('low_stock')
                    : paths.dashboard.inventory.root
                }
                linkLabel={canReports ? t('Low-stock report') : t('Stock')}
                empty={t('Nothing is running low.')}
              >
                {data.low_stock.items.map((item) => (
                  <ListRow
                    key={item.key}
                    primary={item.label}
                    secondary={t('{{location}} · reorder at {{qty}}', {
                      location: item.location,
                      qty: formatQty(item.reorder_point),
                    })}
                    value={formatQty(item.on_hand)}
                    label={STOCK_STATUS[item.status] && t(STOCK_STATUS[item.status].label)}
                    labelColor={STOCK_STATUS[item.status]?.color}
                  />
                ))}
              </ListWidget>
            </Grid>
          )}

          {can('expenses.view') && (
            <Grid size={{ xs: 12, md: 6 }}>
              <ExpensesWidget locationId={locationId} />
            </Grid>
          )}

          {!today && (
            <Grid size={12}>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {t('Sales figures show for people who can see reports or all sales.')}
              </Typography>
            </Grid>
          )}
        </Grid>
      )}
    </DashboardContent>
  );
}

/** "S-12 opened 21 Dec 2026 9:00 am by Rana · 4 sales, last 5 minutes ago" */
function tillSession(t, till) {
  const vars = { session: till.session_number, when: fDateTime(till.opened_at) };
  const opened = till.opened_by
    ? t('{{session}} opened {{when}} by {{name}}', { ...vars, name: till.opened_by })
    : t('{{session}} opened {{when}}', vars);
  if (till.sales === null || till.sales === undefined) return opened;
  const count = Number(till.sales) || 0;
  const sold = till.last_sale_at
    ? t('{{count}} sales, last {{when}}', { count, when: fFromNow(till.last_sale_at) })
    : t('{{count}} sales', { count });
  return `${opened} · ${sold}`;
}
