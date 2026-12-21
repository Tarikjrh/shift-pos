import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import TableRow from '@mui/material/TableRow';
import Skeleton from '@mui/material/Skeleton';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import TableContainer from '@mui/material/TableContainer';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { fDate, fDateTime } from 'src/utils/format-time';

import { useCurrencies } from 'src/hooks';
import { useTranslate } from 'src/locales';
import { DashboardContent } from 'src/layouts/dashboard';
import {
  stockKeys,
  purchasingKeys,
  getErrorMessage,
  closePurchaseOrder,
  fetchPurchaseOrder,
  placePurchaseOrder,
  cancelPurchaseOrder,
  receivePurchaseOrder,
  fetchPurchaseReceipts,
  PURCHASE_ORDER_STATUSES,
  fetchPurchaseOrderItems,
  fetchPurchaseReceiptItems,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { formatQty } from 'src/sections/inventory/stock-utils';

import { usePermissions } from 'src/auth/hooks';

import { receivingLines } from '../purchasing-utils';

// ----------------------------------------------------------------------

export function OrderDetailView({ id }) {
  const { t } = useTranslate('purchasing');
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { format, base } = useCurrencies();

  const [receiving, setReceiving] = useState(false);
  const [typed, setTyped] = useState({});
  const [invoice, setInvoice] = useState('');
  const [receiveNote, setReceiveNote] = useState('');
  const [confirm, setConfirm] = useState(null); // 'place' | 'close'
  const [cancelling, setCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [receiptOpen, setReceiptOpen] = useState(null);

  const order = useQuery({
    queryKey: purchasingKeys.order(id),
    queryFn: () => fetchPurchaseOrder(id),
  });
  const items = useQuery({
    queryKey: purchasingKeys.orderItems(id),
    queryFn: () => fetchPurchaseOrderItems(id),
  });
  const receipts = useQuery({
    queryKey: purchasingKeys.receipts(id),
    queryFn: () => fetchPurchaseReceipts(id),
  });

  const o = order.data;
  const canManage = can('purchasing.manage');
  const showCosts = (items.data ?? []).some((i) => i.unit_cost !== null) || o?.total !== null;
  const receipt = receivingLines(items.data, typed);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: purchasingKeys.all });
    queryClient.invalidateQueries({ queryKey: stockKeys.all });
  };

  const place = useMutation({
    mutationFn: () => placePurchaseOrder(id),
    onSuccess: () => {
      refresh();
      setConfirm(null);
      toast.success(
        t('{{number}} placed with {{supplier}}', { number: o.number, supplier: o.supplier_name })
      );
    },
  });
  const close = useMutation({
    mutationFn: () => closePurchaseOrder(id),
    onSuccess: () => {
      refresh();
      setConfirm(null);
      toast.success(t('{{number}} closed', { number: o.number }));
    },
  });
  const cancel = useMutation({
    mutationFn: () => cancelPurchaseOrder({ id, reason: cancelReason.trim() }),
    onSuccess: () => {
      refresh();
      setCancelling(false);
      toast.success(t('{{number}} cancelled', { number: o.number }));
    },
  });
  const receive = useMutation({
    mutationFn: () =>
      receivePurchaseOrder({
        id,
        items: receipt.lines,
        supplierInvoice: invoice.trim(),
        note: receiveNote.trim(),
      }),
    onSuccess: (result) => {
      refresh();
      setReceiving(false);
      toast.success(
        result.status === 'received'
          ? t('{{number}}: received {{count}} lines, order complete', {
              count: Number(result.lines),
              number: result.number,
            })
          : t('{{number}}: received {{count}} lines', {
              count: Number(result.lines),
              number: result.number,
            })
      );
    },
  });

  if (order.isPending) {
    return (
      <DashboardContent maxWidth="lg">
        <Skeleton height={360} />
      </DashboardContent>
    );
  }
  if (!o) {
    return (
      <DashboardContent maxWidth="lg">
        <Alert severity={order.error ? 'error' : 'warning'}>
          {order.error
            ? getErrorMessage(order.error)
            : t('This purchase order doesn’t exist or isn’t at your locations.')}
        </Alert>
      </DashboardContent>
    );
  }

  const isOpen = ['ordered', 'partially_received'].includes(o.status);
  const canReceive = can('purchasing.receive') && isOpen;
  const status = PURCHASE_ORDER_STATUSES[o.status];
  const foreign = o.currency !== base?.code;

  const startReceiving = () => {
    setTyped({});
    setInvoice('');
    setReceiveNote('');
    setReceiving(true);
  };

  const setTypedLine = (itemId, patch) =>
    setTyped((prev) => ({ ...prev, [itemId]: { ...prev[itemId], ...patch } }));

  const timeline = [
    { label: t('Created'), at: o.created_at, by: o.created_by_name },
    o.ordered_at && { label: t('Placed'), at: o.ordered_at, by: o.ordered_by_name },
    o.closed_at && { label: t('Closed'), at: o.closed_at },
    o.cancelled_at && { label: t('Cancelled'), at: o.cancelled_at, note: o.cancel_reason },
  ].filter(Boolean);

  return (
    <DashboardContent maxWidth="lg">
      <CustomBreadcrumbs
        heading={t('Purchase order {{number}}', { number: o.number })}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Purchase orders'), href: paths.dashboard.purchasing.root },
          { name: o.number },
        ]}
        action={
          !receiving && (
            <Box sx={{ gap: 1, display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {canManage && ['draft', 'ordered'].includes(o.status) && (
                <Button variant="outlined" color="error" onClick={() => setCancelling(true)}>
                  {t('Cancel order')}
                </Button>
              )}
              {canManage && isOpen && (
                <Button variant="outlined" onClick={() => setConfirm('close')}>
                  {t('Close')}
                </Button>
              )}
              {canManage && o.receipt_count > 0 && (
                <Button
                  variant="outlined"
                  startIcon={<Iconify icon="solar:reply-bold" />}
                  onClick={() => router.push(`${paths.dashboard.purchasing.newReturn}?order=${id}`)}
                >
                  {t('Return items')}
                </Button>
              )}
              {canManage && o.status === 'draft' && (
                <>
                  <Button
                    variant="outlined"
                    startIcon={<Iconify icon="solar:pen-bold" />}
                    onClick={() => router.push(paths.dashboard.purchasing.editOrder(id))}
                  >
                    {t('Edit')}
                  </Button>
                  <Button
                    variant="contained"
                    startIcon={<Iconify icon="solar:cart-3-bold" />}
                    onClick={() => setConfirm('place')}
                  >
                    {t('Place order')}
                  </Button>
                </>
              )}
              {canReceive && (
                <Button
                  variant="contained"
                  startIcon={<Iconify icon="solar:inbox-in-bold" />}
                  onClick={startReceiving}
                >
                  {t('Receive')}
                </Button>
              )}
            </Box>
          )
        }
        sx={{ mb: 3 }}
      />

      <Card sx={{ p: 3, mb: 3 }}>
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          spacing={3}
          divider={<Divider flexItem orientation="vertical" sx={{ borderStyle: 'dashed' }} />}
        >
          <Box sx={{ flex: 1 }}>
            <Label variant="soft" color={status?.color} sx={{ mb: 1.5 }}>
              {status ? t(status.label) : o.status}
            </Label>
            <Typography
              variant="subtitle1"
              sx={{ cursor: 'pointer' }}
              onClick={() => router.push(paths.dashboard.purchasing.supplier(o.supplier_id))}
            >
              {o.supplier_name}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {[
                t('Deliver to {{location}}', { location: o.location_name }),
                o.expected_at && t('expected {{date}}', { date: fDate(o.expected_at) }),
                o.supplier_reference && t('ref {{reference}}', { reference: o.supplier_reference }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {o.currency}
              {foreign &&
                ` · ${
                  o.status === 'draft'
                    ? t('1 {{base}} = {{rate}} {{currency}} (today; fixed when placed)', {
                        base: base?.code,
                        rate: formatQty(o.exchange_rate),
                        currency: o.currency,
                      })
                    : t('1 {{base}} = {{rate}} {{currency}}', {
                        base: base?.code,
                        rate: formatQty(o.exchange_rate),
                        currency: o.currency,
                      })
                }`}
            </Typography>
            {o.note && (
              <Typography variant="body2" sx={{ mt: 1 }}>
                {o.note}
              </Typography>
            )}
          </Box>
          <Stack spacing={1} sx={{ flex: 1 }}>
            {timeline.map((step) => (
              <Box key={step.label}>
                <Typography variant="body2">
                  <strong>{step.label}</strong>{' '}
                  {step.by
                    ? t('{{date}} by {{name}}', { date: fDateTime(step.at), name: step.by })
                    : fDateTime(step.at)}
                </Typography>
                {step.note && (
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    “{step.note}”
                  </Typography>
                )}
              </Box>
            ))}
            {o.total !== null && (
              <Box sx={{ pt: 1 }}>
                <Typography variant="h6">{format(o.total, o.currency)}</Typography>
                {foreign && (
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {format(o.total_base, base?.code)}
                  </Typography>
                )}
              </Box>
            )}
          </Stack>
        </Stack>
      </Card>

      {receiving && (
        <Alert severity="info" sx={{ mb: 3 }}>
          {t(
            'Enter what arrived. Blank = everything still expected on that line; 0 = nothing yet.'
          )}
          {canManage ? ` ${t('Change a unit cost if the invoice price differs.')}` : ''}
        </Alert>
      )}

      <Card sx={{ mb: 3 }}>
        {items.error && (
          <Alert severity="error" sx={{ m: 2 }}>
            {getErrorMessage(items.error)}
          </Alert>
        )}
        <TableContainer>
          <Table size="small" sx={{ minWidth: 640 }}>
            <TableHead>
              <TableRow>
                <TableCell>{t('Item')}</TableCell>
                <TableCell align="right">{t('On hand')}</TableCell>
                <TableCell align="right">{t('Ordered')}</TableCell>
                <TableCell align="right">{t('Received')}</TableCell>
                {receiving && <TableCell align="right">{t('Receiving now')}</TableCell>}
                {showCosts && <TableCell align="right">{t('Unit cost')}</TableCell>}
                {showCosts && !receiving && <TableCell align="right">{t('Total')}</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {(items.data ?? []).map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <Typography variant="subtitle2">{item.label}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {[
                        item.sku,
                        item.supplier_sku && t('theirs: {{sku}}', { sku: item.supplier_sku }),
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">{formatQty(item.on_hand)}</TableCell>
                  <TableCell align="right">{formatQty(item.quantity)}</TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      color: Number(item.quantity_remaining) === 0 ? 'success.main' : undefined,
                    }}
                  >
                    {formatQty(item.quantity_received)}
                  </TableCell>
                  {receiving && (
                    <TableCell align="right">
                      <TextField
                        size="small"
                        value={typed[item.id]?.quantity ?? ''}
                        placeholder={formatQty(item.quantity_remaining)}
                        onChange={(e) => setTypedLine(item.id, { quantity: e.target.value })}
                        slotProps={{
                          htmlInput: {
                            inputMode: 'decimal',
                            'aria-label': t('Receiving now: {{name}}', { name: item.label }),
                            style: { textAlign: 'right' },
                          },
                        }}
                        sx={{ width: 100 }}
                      />
                    </TableCell>
                  )}
                  {showCosts && (
                    <TableCell align="right">
                      {receiving && canManage ? (
                        <TextField
                          size="small"
                          value={typed[item.id]?.unit_cost ?? ''}
                          placeholder={String(Number(item.unit_cost))}
                          onChange={(e) => setTypedLine(item.id, { unit_cost: e.target.value })}
                          slotProps={{
                            htmlInput: {
                              inputMode: 'decimal',
                              'aria-label': t('Unit cost of {{name}}', { name: item.label }),
                              style: { textAlign: 'right' },
                            },
                          }}
                          sx={{ width: 120 }}
                        />
                      ) : (
                        format(item.unit_cost, o.currency)
                      )}
                    </TableCell>
                  )}
                  {showCosts && !receiving && (
                    <TableCell align="right">{format(item.line_total, o.currency)}</TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>

        {receiving && (
          <Box sx={{ p: 2.5 }}>
            <Box
              sx={{ gap: 2, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 2fr' } }}
            >
              <TextField
                label={t('Supplier invoice no.')}
                value={invoice}
                onChange={(e) => setInvoice(e.target.value)}
                slotProps={{ htmlInput: { maxLength: 80 } }}
              />
              <TextField
                label={t('Note')}
                value={receiveNote}
                onChange={(e) => setReceiveNote(e.target.value)}
                slotProps={{ htmlInput: { maxLength: 1000 } }}
              />
            </Box>
            {!receipt.valid && (
              <Alert severity="warning" sx={{ mt: 2 }}>
                {t('Enter at least one quantity received (numbers only).')}
              </Alert>
            )}
            {receive.error && (
              <Alert severity="error" sx={{ mt: 2 }}>
                {getErrorMessage(receive.error)}
              </Alert>
            )}
            <Stack direction="row" spacing={1.5} sx={{ mt: 2, justifyContent: 'flex-end' }}>
              <Button variant="outlined" color="inherit" onClick={() => setReceiving(false)}>
                {t('Back')}
              </Button>
              <Button
                variant="contained"
                loading={receive.isPending}
                disabled={!receipt.valid}
                onClick={() => receive.mutate()}
              >
                {t('Receive {{qty}} units', {
                  count: Number(receipt.units),
                  qty: formatQty(receipt.units),
                })}
              </Button>
            </Stack>
          </Box>
        )}
      </Card>

      {!!receipts.data?.length && (
        <Card>
          <Typography variant="h6" sx={{ p: 2.5, pb: 1 }}>
            {t('Receipts')}
          </Typography>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>{t('Number')}</TableCell>
                <TableCell>{t('When')}</TableCell>
                <TableCell>{t('Invoice')}</TableCell>
                <TableCell align="right">{t('Units')}</TableCell>
                {showCosts && <TableCell align="right">{t('Total')}</TableCell>}
                <TableCell>{t('By')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {receipts.data.map((r) => (
                <TableRow
                  key={r.id}
                  hover
                  sx={{ cursor: 'pointer' }}
                  onClick={() => setReceiptOpen(r)}
                >
                  <TableCell>{r.number}</TableCell>
                  <TableCell>{fDateTime(r.created_at)}</TableCell>
                  <TableCell>{r.supplier_invoice ?? '—'}</TableCell>
                  <TableCell align="right">{formatQty(r.quantity)}</TableCell>
                  {showCosts && <TableCell align="right">{format(r.total, r.currency)}</TableCell>}
                  <TableCell>{r.staff_name ?? '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <ReceiptDialog
        receipt={receiptOpen}
        onClose={() => setReceiptOpen(null)}
        format={format}
        baseCode={base?.code}
      />

      <ConfirmDialog
        open={confirm === 'place'}
        onClose={() => setConfirm(null)}
        title={t('Place {{number}}?', { number: o.number })}
        content={
          foreign
            ? t(
                'It’s now ordered from {{supplier}} and today’s {{currency}} rate is fixed on it. Lines can’t be changed after this.',
                { supplier: o.supplier_name, currency: o.currency }
              )
            : t('It’s now ordered from {{supplier}}. Lines can’t be changed after this.', {
                supplier: o.supplier_name,
              })
        }
        action={
          <Button variant="contained" loading={place.isPending} onClick={() => place.mutate()}>
            {t('Place order')}
          </Button>
        }
      />
      <ConfirmDialog
        open={confirm === 'close'}
        onClose={() => setConfirm(null)}
        title={t('Close {{number}}?', { number: o.number })}
        content={t('Nothing more is expected on this order. What was received stays in stock.')}
        action={
          <Button variant="contained" loading={close.isPending} onClick={() => close.mutate()}>
            {t('Close order')}
          </Button>
        }
      />
      <Dialog open={cancelling} onClose={() => setCancelling(false)} fullWidth maxWidth="xs">
        <DialogTitle>{t('Cancel {{number}}?', { number: o.number })}</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            autoFocus
            sx={{ mt: 1 }}
            label={o.status === 'ordered' ? t('Reason (required)') : t('Reason')}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />
        </DialogContent>
        <DialogActions>
          <Button variant="outlined" color="inherit" onClick={() => setCancelling(false)}>
            {t('Keep it')}
          </Button>
          <Button
            variant="contained"
            color="error"
            loading={cancel.isPending}
            disabled={o.status === 'ordered' && !cancelReason.trim()}
            onClick={() => cancel.mutate()}
          >
            {t('Cancel order')}
          </Button>
        </DialogActions>
      </Dialog>
    </DashboardContent>
  );
}

// ----------------------------------------------------------------------

function ReceiptDialog({ receipt, onClose, format, baseCode }) {
  const { t } = useTranslate('purchasing');
  const lines = useQuery({
    queryKey: purchasingKeys.receiptItems(receipt?.id),
    queryFn: () => fetchPurchaseReceiptItems(receipt.id),
    enabled: !!receipt,
  });
  const showCosts = (lines.data ?? []).some((l) => l.unit_cost !== null);

  return (
    <Dialog open={!!receipt} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t('Receipt {{number}}', { number: receipt?.number })}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
          {receipt && fDateTime(receipt.created_at)}
          {receipt?.staff_name ? ` · ${receipt.staff_name}` : ''}
          {receipt?.supplier_invoice
            ? ` · ${t('invoice {{number}}', { number: receipt.supplier_invoice })}`
            : ''}
          {receipt?.note ? ` · ${receipt.note}` : ''}
        </Typography>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>{t('Item')}</TableCell>
              <TableCell align="right">{t('Qty')}</TableCell>
              {showCosts && <TableCell align="right">{t('Unit cost')}</TableCell>}
              {showCosts && receipt?.currency !== baseCode && (
                <TableCell align="right">{t('In {{currency}}', { currency: baseCode })}</TableCell>
              )}
            </TableRow>
          </TableHead>
          <TableBody>
            {(lines.data ?? []).map((l) => (
              <TableRow key={l.id}>
                <TableCell>{l.label}</TableCell>
                <TableCell align="right">{formatQty(l.quantity)}</TableCell>
                {showCosts && (
                  <TableCell align="right">{format(l.unit_cost, receipt?.currency)}</TableCell>
                )}
                {showCosts && receipt?.currency !== baseCode && (
                  <TableCell align="right">{format(l.unit_cost_base, baseCode)}</TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" color="inherit" onClick={onClose}>
          {t('Close')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
