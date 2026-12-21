import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';

import Grid from '@mui/material/Grid';
import Alert from '@mui/material/Alert';
import MenuItem from '@mui/material/MenuItem';
import Skeleton from '@mui/material/Skeleton';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';

import { fToNow, fDateTime } from 'src/utils/format-time';

import { DashboardContent } from 'src/layouts/dashboard';
import { useCurrencies, useWorkingLocation } from 'src/hooks';
import { reportKeys, fetchDashboard, getErrorMessage } from 'src/api';

import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { formatQty } from 'src/sections/inventory/stock-utils';

import { usePermissions } from 'src/auth/hooks';

import { ListRow, ListWidget, ChartWidget, SummaryWidget } from '../overview-widgets';
import { plural, daysChart, hoursChart, averageTicket, percentChange } from '../overview-utils';

// ----------------------------------------------------------------------

const STOCK_STATUS = {
  low: { label: 'Low', color: 'warning' },
  out: { label: 'Out', color: 'error' },
  negative: { label: 'Below zero', color: 'error' },
};

export function OverviewView() {
  const [searchParams, setSearchParams] = useSearchParams();
  const working = useWorkingLocation();
  const { format, base } = useCurrencies();
  const { canAny } = usePermissions();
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
        heading="Dashboard"
        links={[{ name: allLocations ? 'All your locations' : (working.location?.name ?? '') }]}
        action={
          working.locations.length > 1 && (
            <TextField
              select
              size="small"
              label="Showing"
              value={allLocations ? 'all' : 'working'}
              onChange={(e) =>
                setSearchParams(e.target.value === 'all' ? { location: 'all' } : {}, {
                  replace: true,
                })
              }
              sx={{ minWidth: 220 }}
            >
              {working.locationId && (
                <MenuItem value="working">Working location · {working.location?.name}</MenuItem>
              )}
              <MenuItem value="all">All your locations</MenuItem>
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
                  title="Net sales today"
                  value={money(today.net)}
                  change={percentChange(today.net, sales.yesterday.net)}
                  caption={`vs yesterday (${money(sales.yesterday.net)})`}
                  icon="solar:wad-of-money-bold"
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <SummaryWidget
                  title="Sales today"
                  value={formatQty(today.sales)}
                  caption={`${plural(today.items, 'item', formatQty)} · yesterday ${plural(sales.yesterday.sales, 'sale', formatQty)}`}
                  icon="solar:cart-3-bold"
                  color="info"
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <SummaryWidget
                  title="Average sale"
                  value={money(averageTicket(today.net, today.sales))}
                  caption={`Discounts given ${money(today.discounts)}`}
                  icon="solar:bill-list-bold-duotone"
                  color="success"
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <SummaryWidget
                  title="Refunds today"
                  value={money(data.refunds_today?.total ?? 0)}
                  caption={plural(data.refunds_today?.count, 'refund', formatQty)}
                  icon="solar:reply-bold"
                  color="warning"
                />
              </Grid>

              <Grid size={{ xs: 12, md: 8 }}>
                <ChartWidget
                  title="Net sales, last 14 days"
                  subheader="Voided sales left out; refunds taken off the day of the sale"
                  chart={{ ...daysChart(sales.days), type: 'bar' }}
                  formatY={money}
                />
              </Grid>
            </>
          )}

          <Grid size={{ xs: 12, md: today ? 4 : 6 }}>
            <ListWidget
              title="Exchange rates"
              subheader={`Per 1 ${data.currency}`}
              href={
                canAny(['rates.manage', 'currencies.manage'])
                  ? paths.dashboard.settings.currencies
                  : null
              }
              linkLabel="Set rates"
              empty="Only the base currency is active."
            >
              {(data.rates ?? []).map((r) => (
                <ListRow
                  key={r.code}
                  primary={r.code}
                  secondary={
                    r.effective_from
                      ? `Set ${fToNow(r.effective_from)}${r.set_by ? ` by ${r.set_by}` : ''}`
                      : 'No rate set yet'
                  }
                  value={r.rate ? Number(r.rate).toLocaleString('en-US') : '—'}
                />
              ))}
            </ListWidget>
          </Grid>

          {today && (
            <Grid size={{ xs: 12, md: 6 }}>
              <ChartWidget
                title="Today by hour"
                subheader="Business time zone"
                chart={{ ...hoursChart(sales.hours), type: 'bar' }}
                formatY={money}
                height={260}
              />
            </Grid>
          )}

          {data.top_sellers && (
            <Grid size={{ xs: 12, md: 6 }}>
              <ListWidget
                title="Top sellers"
                subheader="Last 7 days, net of refunds"
                href={canReports ? paths.dashboard.reports.report('sales_by_variant') : null}
                linkLabel="Sales by item"
                empty="No sales in the last 7 days."
              >
                {data.top_sellers.map((t, i) => (
                  <ListRow
                    key={t.variant_id}
                    primary={`${i + 1}. ${t.label}`}
                    secondary={`${formatQty(t.quantity)} sold${t.product_type === 'service' ? ' · service' : ''}`}
                    value={money(t.net)}
                  />
                ))}
              </ListWidget>
            </Grid>
          )}

          {data.tills && (
            <Grid size={{ xs: 12, md: data.low_stock ? 7 : 12 }}>
              <ListWidget
                title="Tills"
                subheader={`${data.tills.filter((t) => t.session_id).length} of ${data.tills.length} open`}
                href={canAny(['registers.manage']) ? paths.dashboard.settings.tills : null}
                linkLabel="Manage tills"
                empty="No tills registered here yet."
              >
                {data.tills.map((t) => (
                  <ListRow
                    key={t.register_id}
                    primary={`${t.register} · ${t.location}`}
                    secondary={
                      t.session_id
                        ? `${t.session_number} opened ${fDateTime(t.opened_at)}${t.opened_by ? ` by ${t.opened_by}` : ''}${
                            t.sales !== null && t.sales !== undefined
                              ? ` · ${plural(t.sales, 'sale')}${t.last_sale_at ? `, last ${fToNow(t.last_sale_at)}` : ''}`
                              : ''
                          }`
                        : 'Closed'
                    }
                    value={
                      t.session_id && t.net !== null && t.net !== undefined
                        ? money(t.net)
                        : undefined
                    }
                    label={t.session_id ? 'Open' : 'Closed'}
                    labelColor={t.session_id ? 'success' : 'default'}
                  />
                ))}
              </ListWidget>
            </Grid>
          )}

          {data.low_stock && (
            <Grid size={{ xs: 12, md: data.tills ? 5 : 12 }}>
              <ListWidget
                title="Low stock"
                subheader={`${data.low_stock.count} item${data.low_stock.count === 1 ? '' : 's'} at or under the reorder point`}
                href={
                  canReports
                    ? paths.dashboard.reports.report('low_stock')
                    : paths.dashboard.inventory.root
                }
                linkLabel={canReports ? 'Low-stock report' : 'Stock'}
                empty="Nothing is running low."
              >
                {data.low_stock.items.map((item) => (
                  <ListRow
                    key={item.key}
                    primary={item.label}
                    secondary={`${item.location} · reorder at ${formatQty(item.reorder_point)}`}
                    value={formatQty(item.on_hand)}
                    label={STOCK_STATUS[item.status]?.label}
                    labelColor={STOCK_STATUS[item.status]?.color}
                  />
                ))}
              </ListWidget>
            </Grid>
          )}

          {!today && (
            <Grid size={12}>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                Sales figures show for people who can see reports or all sales.
              </Typography>
            </Grid>
          )}
        </Grid>
      )}
    </DashboardContent>
  );
}
