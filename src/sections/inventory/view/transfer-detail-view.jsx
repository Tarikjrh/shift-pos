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

import { fDateTime } from 'src/utils/format-time';

import { useTranslate } from 'src/locales';
import { DashboardContent } from 'src/layouts/dashboard';
import {
  stockKeys,
  getErrorMessage,
  TRANSFER_STATUSES,
  sendStockTransfer,
  fetchStockTransfer,
  cancelStockTransfer,
  receiveStockTransfer,
  fetchStockTransferItems,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { ConfirmDialog } from 'src/components/custom-dialog';
import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { usePermissions } from 'src/auth/hooks';

import { formatQty, receiveSummary, formatSignedQty } from '../stock-utils';

// ----------------------------------------------------------------------

export function TransferDetailView({ id }) {
  const { t } = useTranslate('inventory');
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can } = usePermissions();

  const [receiving, setReceiving] = useState(false);
  const [received, setReceived] = useState({});
  const [receiveNote, setReceiveNote] = useState('');
  const [confirmSend, setConfirmSend] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const transfer = useQuery({
    queryKey: stockKeys.transfer(id),
    queryFn: () => fetchStockTransfer(id),
  });
  const items = useQuery({
    queryKey: stockKeys.transferItems(id),
    queryFn: () => fetchStockTransferItems(id),
  });

  const tr = transfer.data;
  const canTransfer = can('stock.transfer');
  const summary = receiveSummary(items.data, received);

  const refresh = () => queryClient.invalidateQueries({ queryKey: stockKeys.all });

  const send = useMutation({
    mutationFn: () => sendStockTransfer(id),
    onSuccess: (result) => {
      refresh();
      setConfirmSend(false);
      toast.success(t('Transfer {{number}} sent', { number: result.number }));
      if (result.negative?.length) {
        toast.warning(t('Now below zero: {{items}}', { items: result.negative.join(', ') }));
      }
    },
  });

  const receive = useMutation({
    mutationFn: () =>
      receiveStockTransfer({
        id,
        items: summary.lines.map((l) => ({ item_id: l.id, quantity_received: l.received })),
        note: receiveNote.trim(),
      }),
    onSuccess: (result) => {
      refresh();
      setReceiving(false);
      toast.success(
        result.discrepancies
          ? t('Received with {{count}} lines different from what was sent', {
              count: result.discrepancies,
            })
          : t('Transfer {{number}} received', { number: result.number })
      );
    },
  });

  const cancel = useMutation({
    mutationFn: () => cancelStockTransfer({ id, reason: cancelReason.trim() }),
    onSuccess: () => {
      refresh();
      setCancelling(false);
      toast.success(
        tr?.status === 'sent'
          ? t('Transfer cancelled: the stock is back at the source')
          : t('Draft cancelled')
      );
    },
  });

  if (transfer.isPending) {
    return (
      <DashboardContent maxWidth="lg">
        <Skeleton height={360} />
      </DashboardContent>
    );
  }

  if (!tr) {
    return (
      <DashboardContent maxWidth="lg">
        <Alert severity={transfer.error ? 'error' : 'warning'}>
          {transfer.error
            ? getErrorMessage(transfer.error)
            : t('This transfer doesn’t exist or doesn’t involve your locations.')}
        </Alert>
      </DashboardContent>
    );
  }

  const status = TRANSFER_STATUSES[tr.status];
  const canReceive = canTransfer && tr.status === 'sent' && tr.at_to;
  const canCancel =
    canTransfer &&
    ((tr.status === 'draft' && tr.at_from) || (tr.status === 'sent' && (tr.at_from || tr.at_to)));
  const showReceived = tr.status === 'received';
  const needsNote = receiving && summary.discrepancies > 0 && !receiveNote.trim();

  const timeline = [
    { label: t('Created'), at: tr.created_at, by: tr.created_by_name },
    tr.sent_at && { label: t('Sent'), at: tr.sent_at, by: tr.sent_by_name },
    tr.received_at && {
      label: t('Received'),
      at: tr.received_at,
      by: tr.received_by_name,
      note: tr.receive_note,
    },
    tr.cancelled_at && { label: t('Cancelled'), at: tr.cancelled_at, note: tr.cancel_reason },
  ].filter(Boolean);

  return (
    <DashboardContent maxWidth="lg">
      <CustomBreadcrumbs
        heading={t('Transfer {{number}}', { number: tr.number })}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Stock'), href: paths.dashboard.inventory.root },
          { name: t('Transfers'), href: paths.dashboard.inventory.transfers },
          { name: tr.number },
        ]}
        action={
          <Box sx={{ gap: 1, display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {canCancel && !receiving && (
              <Button variant="outlined" color="error" onClick={() => setCancelling(true)}>
                {tr.status === 'draft' ? t('Cancel draft') : t('Cancel transfer')}
              </Button>
            )}
            {canTransfer && tr.status === 'draft' && tr.at_from && (
              <>
                <Button
                  variant="outlined"
                  startIcon={<Iconify icon="solar:pen-bold" />}
                  onClick={() => router.push(paths.dashboard.inventory.editTransfer(id))}
                >
                  {t('Edit')}
                </Button>
                <Button
                  variant="contained"
                  startIcon={<Iconify icon="solar:transfer-horizontal-bold-duotone" />}
                  onClick={() => setConfirmSend(true)}
                >
                  {t('Send')}
                </Button>
              </>
            )}
            {canReceive && !receiving && (
              <Button
                variant="contained"
                startIcon={<Iconify icon="solar:inbox-in-bold" />}
                onClick={() => {
                  setReceived({});
                  setReceiveNote('');
                  setReceiving(true);
                }}
              >
                {t('Receive')}
              </Button>
            )}
          </Box>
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
              {status ? t(status.label) : tr.status}
            </Label>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Box>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {t('From')}
                </Typography>
                <Typography variant="subtitle1">{tr.from_location_name}</Typography>
              </Box>
              <Iconify
                icon="eva:arrow-forward-fill"
                sx={{ color: 'text.disabled', '[dir="rtl"] &': { transform: 'scaleX(-1)' } }}
              />
              <Box>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {t('To')}
                </Typography>
                <Typography variant="subtitle1">{tr.to_location_name}</Typography>
              </Box>
            </Stack>
            {tr.note && (
              <Typography variant="body2" sx={{ mt: 1.5, color: 'text.secondary' }}>
                {tr.note}
              </Typography>
            )}
          </Box>
          <Stack spacing={1} sx={{ flex: 1 }}>
            {timeline.map((step) => (
              <Box key={step.label}>
                <Typography variant="body2">
                  <strong>{step.label}</strong>{' '}
                  {step.by
                    ? t('{{when}} by {{name}}', { when: fDateTime(step.at), name: step.by })
                    : fDateTime(step.at)}
                </Typography>
                {step.note && (
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    “{step.note}”
                  </Typography>
                )}
              </Box>
            ))}
          </Stack>
        </Stack>
      </Card>

      {tr.status === 'sent' && !tr.at_to && (
        <Alert severity="info" sx={{ mb: 3 }}>
          {t('In transit. {{location}} receives it when it arrives.', {
            location: tr.to_location_name,
          })}
        </Alert>
      )}

      {receiving && (
        <Alert severity="info" sx={{ mb: 3 }}>
          {t(
            'Enter what actually arrived. Lines left blank arrived as sent. Missing items stay recorded on the transfer.'
          )}
        </Alert>
      )}

      <Card>
        {items.error && (
          <Alert severity="error" sx={{ m: 2 }}>
            {getErrorMessage(items.error)}
          </Alert>
        )}
        <TableContainer>
          <Table size="small" sx={{ minWidth: 560 }}>
            <TableHead>
              <TableRow>
                <TableCell>{t('Item')}</TableCell>
                {tr.status === 'draft' && tr.at_from && (
                  <TableCell align="right">
                    {t('On hand at {{location}}', { location: tr.from_location_name })}
                  </TableCell>
                )}
                <TableCell align="right">
                  {tr.status === 'draft' ? t('To send') : t('Sent')}
                </TableCell>
                {(receiving || showReceived) && (
                  <TableCell align="right">{t('Received')}</TableCell>
                )}
                {(receiving || showReceived) && (
                  <TableCell align="right">{t('Difference')}</TableCell>
                )}
              </TableRow>
            </TableHead>
            <TableBody>
              {(items.data ?? []).map((item, index) => {
                const line = summary.lines[index];
                const difference = showReceived ? Number(item.discrepancy) : line?.difference;
                return (
                  <TableRow key={item.id}>
                    <TableCell>
                      <Typography variant="subtitle2">{item.label}</Typography>
                      {item.sku && (
                        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                          {item.sku}
                        </Typography>
                      )}
                    </TableCell>
                    {tr.status === 'draft' && tr.at_from && (
                      <TableCell
                        align="right"
                        sx={{
                          color:
                            Number(item.from_on_hand) < Number(item.quantity)
                              ? 'warning.main'
                              : undefined,
                        }}
                      >
                        {formatQty(item.from_on_hand)}
                      </TableCell>
                    )}
                    <TableCell align="right">{formatQty(item.quantity)}</TableCell>
                    {receiving && (
                      <TableCell align="right">
                        <TextField
                          size="small"
                          value={received[item.id] ?? ''}
                          placeholder={formatQty(item.quantity)}
                          onChange={(e) =>
                            setReceived((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          slotProps={{
                            htmlInput: {
                              inputMode: 'decimal',
                              'aria-label': t('Received quantity of {{item}}', {
                                item: item.label,
                              }),
                              style: { textAlign: 'end' },
                            },
                          }}
                          sx={{ width: 110 }}
                        />
                      </TableCell>
                    )}
                    {showReceived && (
                      <TableCell align="right">{formatQty(item.quantity_received)}</TableCell>
                    )}
                    {(receiving || showReceived) && (
                      <TableCell
                        align="right"
                        sx={{
                          color: difference
                            ? difference < 0
                              ? 'error.main'
                              : 'warning.main'
                            : 'text.disabled',
                        }}
                      >
                        {difference ? formatSignedQty(difference) : '—'}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>

        {receiving && (
          <Box sx={{ p: 2.5 }}>
            {summary.discrepancies > 0 && (
              <Alert severity="warning" sx={{ mb: 2 }}>
                {t('{{count}} lines differ from what was sent.', {
                  count: summary.discrepancies,
                })}{' '}
                {summary.missing > 0 && t('Missing: {{qty}}.', { qty: formatQty(summary.missing) })}{' '}
                {summary.extra > 0 && t('Extra: {{qty}}.', { qty: formatQty(summary.extra) })}{' '}
                {t('Add a note saying why.')}
              </Alert>
            )}
            <TextField
              fullWidth
              label={t('Note')}
              value={receiveNote}
              onChange={(e) => setReceiveNote(e.target.value)}
              error={needsNote && receive.isError}
              placeholder={
                summary.discrepancies
                  ? t('Required: e.g. one bottle broke in transit')
                  : t('Optional')
              }
              slotProps={{ htmlInput: { maxLength: 500 } }}
            />
            <Stack direction="row" spacing={1.5} sx={{ mt: 2, justifyContent: 'flex-end' }}>
              <Button variant="outlined" color="inherit" onClick={() => setReceiving(false)}>
                {t('Back')}
              </Button>
              <Button
                variant="contained"
                loading={receive.isPending}
                disabled={!summary.valid || needsNote}
                onClick={() => receive.mutate()}
              >
                {t('Confirm receipt')}
              </Button>
            </Stack>
          </Box>
        )}
      </Card>

      <ConfirmDialog
        open={confirmSend}
        onClose={() => setConfirmSend(false)}
        title={t('Send {{number}}?', { number: tr.number })}
        content={t('The stock leaves {{from}} now and is in transit until {{to}} receives it.', {
          from: tr.from_location_name,
          to: tr.to_location_name,
        })}
        action={
          <Button variant="contained" loading={send.isPending} onClick={() => send.mutate()}>
            {t('Send')}
          </Button>
        }
      />

      <Dialog open={cancelling} onClose={() => setCancelling(false)} fullWidth maxWidth="xs">
        <DialogTitle>
          {tr.status === 'draft' ? t('Cancel this draft?') : t('Cancel this transfer?')}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2, color: 'text.secondary' }}>
            {tr.status === 'sent'
              ? t('The stock goes back to {{location}}.', { location: tr.from_location_name })
              : t('Nothing has moved yet.')}
          </Typography>
          <TextField
            fullWidth
            autoFocus
            label={tr.status === 'sent' ? t('Reason (required)') : t('Reason')}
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
            disabled={tr.status === 'sent' && !cancelReason.trim()}
            onClick={() => cancel.mutate()}
          >
            {t('Cancel transfer')}
          </Button>
        </DialogActions>
      </Dialog>
    </DashboardContent>
  );
}
