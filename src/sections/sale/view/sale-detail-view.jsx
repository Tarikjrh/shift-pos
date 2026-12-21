import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Link from '@mui/material/Link';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import TableRow from '@mui/material/TableRow';
import Skeleton from '@mui/material/Skeleton';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import TableContainer from '@mui/material/TableContainer';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { fDateTime } from 'src/utils/format-time';

import { roundToStep } from 'src/money';
import { useCurrencies } from 'src/hooks';
import { tKey, useTranslate } from 'src/locales';
import { DashboardContent } from 'src/layouts/dashboard';
import {
  posKeys,
  saleKeys,
  stockKeys,
  clientKeys,
  isTillDevice,
  SALE_STATUSES,
  getErrorMessage,
  fetchSaleDetail,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';
import { HistoryDialog, RecordHistory } from 'src/components/record-history';

import { formatQty } from 'src/sections/inventory/stock-utils';
import { useManagerApproval } from 'src/sections/till/manager-approval';

import { usePermissions } from 'src/auth/hooks';

import { SaleEditDialog } from '../sale-edit-dialog';
import { SaleVoidDialog } from '../sale-void-dialog';
import { SaleRefundDialog } from '../sale-refund-dialog';
import { METHOD_LABELS, describeChange } from '../sale-utils';
import { printSaleCopy, printRefundSlip } from '../sale-print';

// ----------------------------------------------------------------------

function Line({ label, value, strong, color }) {
  return (
    <Box sx={{ py: 0.25, display: 'flex', justifyContent: 'space-between', gap: 2 }}>
      <Typography
        variant={strong ? 'subtitle1' : 'body2'}
        sx={{ color: color ?? 'text.secondary' }}
      >
        {label}
      </Typography>
      <Typography variant={strong ? 'subtitle1' : 'body2'} sx={{ color }}>
        {value}
      </Typography>
    </Box>
  );
}

const HISTORY_LABELS = {
  client_id: tKey('Client'),
  staff_id: tKey('Cashier'),
  location_id: tKey('Store'),
  register_id: tKey('Till'),
  session_id: tKey('Till session'),
  refunded_total: tKey('Refunded'),
  revision_count: tKey('Revisions'),
  void_reason: tKey('Void reason'),
  voided_by: tKey('Voided by'),
  void_approved_by: tKey('Void approved by'),
  discount_approved_by: tKey('Discount approved by'),
  approved_by: tKey('Approved by'),
};

/** Names for the ids the sale's history shows (what this screen already knows). */
function historyLookups(d) {
  const { sale } = d;
  const clients = {};
  if (d.client) clients[d.client.id] = d.client.name;
  d.revisions.forEach((r) =>
    r.changes
      .filter((c) => c.field === 'client')
      .forEach((c) => {
        if (c.from) clients[c.from.id] = c.from.name;
        if (c.to) clients[c.to.id] = c.to.name;
      })
  );
  const staff = {};
  const addStaff = (id, name) => {
    if (id && name) staff[id] = name;
  };
  addStaff(sale.staff_id, sale.staff_name);
  addStaff(sale.voided_by, sale.voided_by_name);
  addStaff(sale.void_approved_by, sale.void_approved_by_name);
  addStaff(sale.discount_approved_by, sale.discount_approved_by_name);
  d.items.forEach((i) => addStaff(i.staff_id, i.staff_name));
  return {
    client_id: clients,
    staff_id: staff,
    voided_by: staff,
    void_approved_by: staff,
    discount_approved_by: staff,
    location_id: { [sale.location_id]: sale.location_name },
    register_id: { [sale.register_id]: sale.register_name },
    session_id: { [sale.session_id]: sale.session_number },
  };
}

const itemLabel = (i) => (i.variant_title ? `${i.name} · ${i.variant_title}` : i.name);

export function SaleDetailView({ id }) {
  const { t } = useTranslate('sales');
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { format } = useCurrencies();
  const approval = useManagerApproval();

  const [dialog, setDialog] = useState(null);
  const [history, setHistory] = useState(false);

  const detail = useQuery({ queryKey: saleKeys.detail(id), queryFn: () => fetchSaleDetail(id) });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: saleKeys.all });
    queryClient.invalidateQueries({ queryKey: stockKeys.all });
    queryClient.invalidateQueries({ queryKey: clientKeys.all });
    queryClient.invalidateQueries({ queryKey: posKeys.all });
  };

  const print = (job) => job.catch((e) => toast.error(getErrorMessage(e)));

  if (detail.isPending) {
    return (
      <DashboardContent maxWidth="lg">
        <Skeleton variant="rounded" height={400} />
      </DashboardContent>
    );
  }
  if (detail.error) {
    return (
      <DashboardContent maxWidth="lg">
        <Alert severity="error">{getErrorMessage(detail.error)}</Alert>
      </DashboardContent>
    );
  }

  const d = detail.data;
  const { sale, rules } = d;
  const status = SALE_STATUSES[sale.status];
  const money = (amount, code = sale.currency) => format(amount, code);
  const currencyRows = d.currencies ?? [];
  const cashStep = (code) => Number(currencyRows.find((c) => c.code === code)?.cash_rounding ?? 0);

  // an action is offered when the rules allow it and the person can do it (or ask a manager at a till)
  const reachable = (permission) => permission && (can(permission) || isTillDevice());
  const canRefund = rules.refundable && reachable('sales.refund');
  const canVoid = rules.voidable && reachable('sales.void');
  const canEdit = !!rules.edit_permission && reachable(rules.edit_permission);

  const otherRates = Object.entries(sale.rates ?? {}).filter(([code]) => code !== sale.currency);
  const methodLabel = (method) => (METHOD_LABELS[method] ? t(METHOD_LABELS[method]) : method);
  const rateText = (code, rate) =>
    t('1 {{base}} = {{rate}} {{code}}', { base: sale.currency, rate: formatQty(rate), code });
  const fieldLabels = Object.fromEntries(
    Object.entries(HISTORY_LABELS).map(([field, label]) => [field, t(label)])
  );

  const voidedText = () => {
    const vars = {
      date: fDateTime(sale.voided_at),
      name: sale.voided_by_name,
      manager: sale.void_approved_by_name,
      reason: sale.void_reason,
    };
    if (sale.voided_by_name && sale.void_approved_by_name)
      return t('Voided {{date}} by {{name}} (approved by {{manager}}): “{{reason}}”', vars);
    if (sale.voided_by_name) return t('Voided {{date}} by {{name}}: “{{reason}}”', vars);
    if (sale.void_approved_by_name)
      return t('Voided {{date}} (approved by {{manager}}): “{{reason}}”', vars);
    return t('Voided {{date}}: “{{reason}}”', vars);
  };

  const discountLabel = () => {
    const vars = { reason: sale.discount_reason, manager: sale.discount_approved_by_name };
    if (sale.discount_reason && sale.discount_approved_by_name)
      return t('Discounts ({{reason}}) · approved by {{manager}}', vars);
    if (sale.discount_reason) return t('Discounts ({{reason}})', vars);
    if (sale.discount_approved_by_name) return t('Discounts · approved by {{manager}}', vars);
    return t('Discounts');
  };

  const clientLink = d.client ? (
    can('clients.view') ? (
      <Link component={RouterLink} href={paths.dashboard.clients.detail(d.client.id)}>
        {d.client.name}
      </Link>
    ) : (
      d.client.name
    )
  ) : null;

  return (
    <DashboardContent maxWidth="lg">
      <CustomBreadcrumbs
        heading={t('Sale {{number}}', { number: sale.number })}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Sales'), href: paths.dashboard.sales.root },
          { name: sale.number },
        ]}
        action={
          <Box sx={{ gap: 1, display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <Button
              variant="outlined"
              startIcon={<Iconify icon="solar:printer-minimalistic-bold" />}
              onClick={() => print(printSaleCopy(sale.id))}
            >
              {t('Print receipt')}
            </Button>
            {can('audit.view') && (
              <Button
                variant="outlined"
                startIcon={<Iconify icon="solar:clock-circle-bold" />}
                onClick={() => setHistory(true)}
              >
                {t('History')}
              </Button>
            )}
            {canEdit && (
              <Button
                variant="outlined"
                startIcon={<Iconify icon="solar:pen-bold" />}
                onClick={() => setDialog('edit')}
              >
                {t('Edit')}
              </Button>
            )}
            {canVoid && (
              <Button variant="outlined" color="error" onClick={() => setDialog('void')}>
                {t('Void')}
              </Button>
            )}
            {canRefund && (
              <Button
                variant="contained"
                color="warning"
                startIcon={<Iconify icon="solar:reply-bold" />}
                onClick={() => setDialog('refund')}
              >
                {t('Refund')}
              </Button>
            )}
          </Box>
        }
        sx={{ mb: 3 }}
      />

      {sale.status === 'voided' && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {voidedText()}
        </Alert>
      )}

      <Card sx={{ p: 3, mb: 3 }}>
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          spacing={3}
          divider={<Divider flexItem orientation="vertical" sx={{ borderStyle: 'dashed' }} />}
        >
          <Box sx={{ flex: 1 }}>
            <Box sx={{ mb: 1.5, gap: 1, display: 'flex', alignItems: 'center' }}>
              <Label variant="soft" color={status?.color ?? 'default'}>
                {status ? t(status.label) : sale.status}
              </Label>
              {sale.revision_count > 0 && (
                <Label variant="outlined">
                  {t('Edited {{count}} times', { count: sale.revision_count })}
                </Label>
              )}
            </Box>
            <Typography variant="subtitle1">{fDateTime(sale.completed_at)}</Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {sale.location_name} · {sale.register_name}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {t('Till session')}{' '}
              <Link
                component={RouterLink}
                href={`${paths.dashboard.sales.root}?session=${sale.session_id}`}
              >
                {sale.session_number}
              </Link>{' '}
              {sale.session_open
                ? t('(open) · cashier {{name}}', { name: sale.staff_name ?? '—' })
                : t('(closed) · cashier {{name}}', { name: sale.staff_name ?? '—' })}
            </Typography>
            <Typography variant="body2" sx={{ mt: 1 }}>
              {t('Client:')} {clientLink ?? t('walk-in')}
              {d.client?.deleted ? ` ${t('(deleted)')}` : ''}
            </Typography>
            {sale.note && (
              <Typography variant="body2" sx={{ mt: 1 }}>
                “{sale.note}”
              </Typography>
            )}
          </Box>

          <Box sx={{ flex: 1 }}>
            <Line label={t('Subtotal')} value={money(sale.subtotal)} />
            {Number(sale.discount_total) > 0 && (
              <Line label={discountLabel()} value={`−${money(sale.discount_total)}`} />
            )}
            {sale.tax_enabled && Number(sale.tax_total) > 0 && (
              <Line
                label={sale.prices_include_tax ? t('Tax included') : t('Tax')}
                value={money(sale.tax_total)}
              />
            )}
            <Line label={t('Total')} value={money(sale.total)} strong color="text.primary" />
            {otherRates.map(([code, rate]) => (
              <Line
                key={code}
                label={t('in {{code}} (1 {{base}} = {{rate}})', {
                  code,
                  base: sale.currency,
                  rate: formatQty(rate),
                })}
                value={money(
                  roundToStep(Number(sale.total) * Number(rate), cashStep(code) || 1),
                  code
                )}
              />
            ))}
            {Number(sale.rounding) !== 0 && (
              <Line label={t('Cash rounding')} value={money(sale.rounding)} />
            )}
            {Number(sale.refunded_total) > 0 && (
              <>
                <Line
                  label={t('Refunded')}
                  value={`−${money(sale.refunded_total)}`}
                  color="warning.main"
                />
                <Line
                  label={t('Net')}
                  value={money(Number(sale.total) - Number(sale.refunded_total))}
                  strong
                  color="text.primary"
                />
              </>
            )}
          </Box>
        </Stack>
      </Card>

      <Card sx={{ mb: 3 }}>
        <CardHeader title={t('Items')} sx={{ mb: 1 }} />
        <TableContainer>
          <Table size="small" sx={{ minWidth: 720 }}>
            <TableHead>
              <TableRow>
                <TableCell>{t('Item')}</TableCell>
                <TableCell align="right">{t('Qty')}</TableCell>
                <TableCell align="right">{t('Price')}</TableCell>
                <TableCell align="right">{t('Discount')}</TableCell>
                {sale.tax_enabled && <TableCell align="right">{t('Tax')}</TableCell>}
                <TableCell align="right">{t('Total')}</TableCell>
                <TableCell>{t('Sold by')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {d.items.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>
                    <Typography variant="body2">{itemLabel(i)}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {[i.sku, i.product_type === 'service' ? t('Service') : null, i.note]
                        .filter(Boolean)
                        .join(' · ')}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    {formatQty(i.quantity)}
                    {Number(i.refunded_quantity) > 0 && (
                      <Typography
                        variant="caption"
                        sx={{ display: 'block', color: 'warning.main' }}
                      >
                        {t('{{quantity}} refunded', { quantity: formatQty(i.refunded_quantity) })}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right">
                    {money(i.unit_price)}
                    {Number(i.unit_price) !== Number(i.list_price) && (
                      <Typography
                        variant="caption"
                        sx={{ display: 'block', color: 'text.secondary' }}
                        title={
                          i.price_approved_by_name
                            ? t('Approved by {{name}}', { name: i.price_approved_by_name })
                            : ''
                        }
                      >
                        {t('list {{price}}', { price: money(i.list_price) })}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right">
                    {Number(i.line_discount) + Number(i.cart_discount) > 0
                      ? `−${money(Number(i.line_discount) + Number(i.cart_discount))}`
                      : '—'}
                    {i.discount_type === 'percent' && (
                      <Typography
                        variant="caption"
                        sx={{ display: 'block', color: 'text.secondary' }}
                      >
                        {formatQty(i.discount_value)}%
                      </Typography>
                    )}
                  </TableCell>
                  {sale.tax_enabled && (
                    <TableCell align="right">
                      {i.tax_rate !== null ? `${formatQty(i.tax_rate)}%` : '—'}
                    </TableCell>
                  )}
                  <TableCell align="right">{money(i.total)}</TableCell>
                  <TableCell>{i.staff_name ?? '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Card>

      <Box
        sx={{
          gap: 3,
          mb: 3,
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
          alignItems: 'start',
        }}
      >
        <Card sx={{ p: 3 }}>
          <Typography variant="h6" sx={{ mb: 2 }}>
            {t('Payments')}
          </Typography>
          {d.payments.map((p) => (
            <Line
              key={p.id}
              label={`${methodLabel(p.method)} ${p.currency}${p.reference ? ` · ${p.reference}` : ''}${
                p.currency !== sale.currency ? ` (= ${money(p.amount_base)})` : ''
              }`}
              value={money(p.amount, p.currency)}
            />
          ))}
          {d.change.map((c, index) => (
            <Line
              key={index}
              label={t('Change {{currency}}', { currency: c.currency })}
              value={`−${money(c.amount, c.currency)}`}
            />
          ))}
          <Divider sx={{ my: 1, borderStyle: 'dashed' }} />
          <Line label={t('Paid')} value={money(sale.paid_total)} />
          {Number(sale.change_total) > 0 && (
            <Line label={t('Change')} value={`−${money(sale.change_total)}`} />
          )}
          {otherRates.length > 0 && (
            <Typography variant="caption" sx={{ mt: 1, display: 'block', color: 'text.secondary' }}>
              {t('Rates at the sale: {{rates}}', {
                rates: otherRates.map(([code, rate]) => rateText(code, rate)).join(' · '),
              })}
            </Typography>
          )}
        </Card>

        <Card sx={{ p: 3 }}>
          <Typography variant="h6" sx={{ mb: 2 }}>
            {t('Revisions')}
          </Typography>
          {d.revisions.length === 0 ? (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {t('Never edited.')}
            </Typography>
          ) : (
            <Stack spacing={2} divider={<Divider flexItem sx={{ borderStyle: 'dashed' }} />}>
              {d.revisions.map((r) => (
                <Box key={r.revision_no}>
                  <Typography variant="subtitle2">
                    #{r.revision_no} · {fDateTime(r.created_at)}
                    {r.staff_name ? ` · ${r.staff_name}` : ''}
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {r.approved_by_name
                      ? t('“{{reason}}” · approved by {{name}}', {
                          reason: r.reason,
                          name: r.approved_by_name,
                        })
                      : t('“{{reason}}”', { reason: r.reason })}
                  </Typography>
                  {r.changes.map((c, index) => (
                    <Typography key={index} variant="body2">
                      {describeChange(c)}
                    </Typography>
                  ))}
                </Box>
              ))}
            </Stack>
          )}
        </Card>
      </Box>

      {d.refunds.length > 0 && (
        <Card sx={{ mb: 3 }}>
          <CardHeader title={t('Refunds')} sx={{ mb: 2 }} />
          <Stack divider={<Divider sx={{ borderStyle: 'dashed' }} />}>
            {d.refunds.map((f) => (
              <Box key={f.id} sx={{ px: 3, pb: 2.5, pt: 0.5 }}>
                <Box sx={{ gap: 2, display: 'flex', alignItems: 'flex-start' }}>
                  <Box sx={{ flex: 1 }}>
                    <Typography variant="subtitle2">
                      {f.number} · {fDateTime(f.created_at)}
                    </Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {[f.location_name, f.register_name, f.staff_name].filter(Boolean).join(' · ')}
                      {f.approved_by_name
                        ? ` · ${t('approved by {{name}}', { name: f.approved_by_name })}`
                        : ''}
                    </Typography>
                    <Typography variant="body2" sx={{ mt: 0.5 }}>
                      {t('“{{reason}}”', { reason: f.reason })}
                      {f.note ? ` ${f.note}` : ''}
                    </Typography>
                  </Box>
                  <Typography variant="subtitle1">−{money(f.total)}</Typography>
                  <Button
                    size="small"
                    color="inherit"
                    startIcon={<Iconify icon="solar:printer-minimalistic-bold" width={16} />}
                    onClick={() => print(printRefundSlip(sale.id, f.id))}
                  >
                    {t('Slip')}
                  </Button>
                </Box>
                <Box sx={{ mt: 1, gap: 3, display: 'flex', flexWrap: 'wrap' }}>
                  <Box sx={{ flex: 1, minWidth: 240 }}>
                    {f.items.map((i) => (
                      <Typography key={i.sale_item_id} variant="body2">
                        {formatQty(i.quantity)} × {itemLabel(i)} · {money(i.amount)}
                        {i.restock ? ` · ${t('back in stock')}` : ''}
                      </Typography>
                    ))}
                  </Box>
                  <Box sx={{ minWidth: 200 }}>
                    {f.payments.length === 0 && (
                      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                        {t('Nothing given back')}
                      </Typography>
                    )}
                    {f.payments.map((p, index) => (
                      <Typography key={index} variant="body2">
                        {t('{{method}}: {{amount}}', {
                          method: methodLabel(p.method),
                          amount: money(p.amount, p.currency),
                        })}
                        {p.reference ? ` · ${p.reference}` : ''}
                      </Typography>
                    ))}
                    {Number(f.rounding) !== 0 && (
                      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                        {t('Cash rounding {{amount}}', { amount: money(f.rounding) })}
                      </Typography>
                    )}
                  </Box>
                </Box>
              </Box>
            ))}
          </Stack>
        </Card>
      )}

      {dialog === 'refund' && (
        <SaleRefundDialog
          detail={d}
          approval={approval}
          onClose={() => setDialog(null)}
          onDone={(summary) => {
            setDialog(null);
            refresh();
            toast.success(
              t('Refund {{number}}: {{amount}}', {
                number: summary.number,
                amount: money(summary.total),
              }),
              {
                action: {
                  label: t('Print slip'),
                  onClick: () => print(printRefundSlip(sale.id, summary.id)),
                },
              }
            );
          }}
        />
      )}
      {dialog === 'void' && (
        <SaleVoidDialog
          detail={d}
          approval={approval}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            refresh();
            toast.success(t('{{number}} voided', { number: sale.number }));
          }}
        />
      )}
      {dialog === 'edit' && (
        <SaleEditDialog
          detail={d}
          approval={approval}
          onClose={() => setDialog(null)}
          onDone={(result) => {
            setDialog(null);
            refresh();
            toast.success(t('Saved as revision {{number}}', { number: result.revision_no }));
          }}
        />
      )}
      {approval.dialog}

      <HistoryDialog
        open={history}
        onClose={() => setHistory(false)}
        title={t('History of {{number}}', { number: sale.number })}
      >
        <RecordHistory
          table="sales"
          id={sale.id}
          related={[{ table: 'refunds', column: 'sale_id', values: [sale.id] }]}
          recordLabels={{
            refunds: (data) => t('Refund {{number}}', { number: data.number ?? '' }),
          }}
          hiddenFields={['rates', 'held_cart']}
          fieldLabels={fieldLabels}
          lookups={historyLookups(d)}
        />
      </HistoryDialog>
    </DashboardContent>
  );
}
