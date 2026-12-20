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

  const t = transfer.data;
  const canTransfer = can('stock.transfer');
  const summary = receiveSummary(items.data, received);

  const refresh = () => queryClient.invalidateQueries({ queryKey: stockKeys.all });

  const send = useMutation({
    mutationFn: () => sendStockTransfer(id),
    onSuccess: (result) => {
      refresh();
      setConfirmSend(false);
      toast.success(`Transfer ${result.number} sent`);
      if (result.negative?.length) toast.warning(`Now below zero: ${result.negative.join(', ')}`);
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
          ? `Received with ${result.discrepancies} line(s) different from what was sent`
          : `Transfer ${result.number} received`
      );
    },
  });

  const cancel = useMutation({
    mutationFn: () => cancelStockTransfer({ id, reason: cancelReason.trim() }),
    onSuccess: () => {
      refresh();
      setCancelling(false);
      toast.success(
        t?.status === 'sent'
          ? 'Transfer cancelled: the stock is back at the source'
          : 'Draft cancelled'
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

  if (!t) {
    return (
      <DashboardContent maxWidth="lg">
        <Alert severity={transfer.error ? 'error' : 'warning'}>
          {transfer.error
            ? getErrorMessage(transfer.error)
            : 'This transfer doesn’t exist or doesn’t involve your locations.'}
        </Alert>
      </DashboardContent>
    );
  }

  const status = TRANSFER_STATUSES[t.status];
  const canReceive = canTransfer && t.status === 'sent' && t.at_to;
  const canCancel =
    canTransfer &&
    ((t.status === 'draft' && t.at_from) || (t.status === 'sent' && (t.at_from || t.at_to)));
  const showReceived = t.status === 'received';
  const needsNote = receiving && summary.discrepancies > 0 && !receiveNote.trim();

  const timeline = [
    { label: 'Created', at: t.created_at, by: t.created_by_name },
    t.sent_at && { label: 'Sent', at: t.sent_at, by: t.sent_by_name },
    t.received_at && {
      label: 'Received',
      at: t.received_at,
      by: t.received_by_name,
      note: t.receive_note,
    },
    t.cancelled_at && { label: 'Cancelled', at: t.cancelled_at, note: t.cancel_reason },
  ].filter(Boolean);

  return (
    <DashboardContent maxWidth="lg">
      <CustomBreadcrumbs
        heading={`Transfer ${t.number}`}
        links={[
          { name: 'Dashboard', href: paths.dashboard.root },
          { name: 'Stock', href: paths.dashboard.inventory.root },
          { name: 'Transfers', href: paths.dashboard.inventory.transfers },
          { name: t.number },
        ]}
        action={
          <Box sx={{ gap: 1, display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {canCancel && !receiving && (
              <Button variant="outlined" color="error" onClick={() => setCancelling(true)}>
                {t.status === 'draft' ? 'Cancel draft' : 'Cancel transfer'}
              </Button>
            )}
            {canTransfer && t.status === 'draft' && t.at_from && (
              <>
                <Button
                  variant="outlined"
                  startIcon={<Iconify icon="solar:pen-bold" />}
                  onClick={() => router.push(paths.dashboard.inventory.editTransfer(id))}
                >
                  Edit
                </Button>
                <Button
                  variant="contained"
                  startIcon={<Iconify icon="solar:transfer-horizontal-bold-duotone" />}
                  onClick={() => setConfirmSend(true)}
                >
                  Send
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
                Receive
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
              {status?.label ?? t.status}
            </Label>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Box>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  From
                </Typography>
                <Typography variant="subtitle1">{t.from_location_name}</Typography>
              </Box>
              <Iconify icon="eva:arrow-forward-fill" sx={{ color: 'text.disabled' }} />
              <Box>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  To
                </Typography>
                <Typography variant="subtitle1">{t.to_location_name}</Typography>
              </Box>
            </Stack>
            {t.note && (
              <Typography variant="body2" sx={{ mt: 1.5, color: 'text.secondary' }}>
                {t.note}
              </Typography>
            )}
          </Box>
          <Stack spacing={1} sx={{ flex: 1 }}>
            {timeline.map((step) => (
              <Box key={step.label}>
                <Typography variant="body2">
                  <strong>{step.label}</strong> {fDateTime(step.at)}
                  {step.by ? ` by ${step.by}` : ''}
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

      {t.status === 'sent' && !t.at_to && (
        <Alert severity="info" sx={{ mb: 3 }}>
          In transit. {t.to_location_name} receives it when it arrives.
        </Alert>
      )}

      {receiving && (
        <Alert severity="info" sx={{ mb: 3 }}>
          Enter what actually arrived. Lines left blank arrived as sent. Missing items stay recorded
          on the transfer.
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
                <TableCell>Item</TableCell>
                {t.status === 'draft' && t.at_from && (
                  <TableCell align="right">On hand at {t.from_location_name}</TableCell>
                )}
                <TableCell align="right">{t.status === 'draft' ? 'To send' : 'Sent'}</TableCell>
                {(receiving || showReceived) && <TableCell align="right">Received</TableCell>}
                {(receiving || showReceived) && <TableCell align="right">Difference</TableCell>}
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
                    {t.status === 'draft' && t.at_from && (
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
                              'aria-label': `Received quantity of ${item.label}`,
                              style: { textAlign: 'right' },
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
                {summary.discrepancies} line(s) differ from what was sent
                {summary.missing ? `: ${formatQty(summary.missing)} missing` : ''}
                {summary.extra
                  ? `${summary.missing ? ',' : ':'} ${formatQty(summary.extra)} extra`
                  : ''}
                . Add a note saying why.
              </Alert>
            )}
            <TextField
              fullWidth
              label="Note"
              value={receiveNote}
              onChange={(e) => setReceiveNote(e.target.value)}
              error={needsNote && receive.isError}
              placeholder={
                summary.discrepancies ? 'Required: e.g. one bottle broke in transit' : 'Optional'
              }
              slotProps={{ htmlInput: { maxLength: 500 } }}
            />
            <Stack direction="row" spacing={1.5} sx={{ mt: 2, justifyContent: 'flex-end' }}>
              <Button variant="outlined" color="inherit" onClick={() => setReceiving(false)}>
                Back
              </Button>
              <Button
                variant="contained"
                loading={receive.isPending}
                disabled={!summary.valid || needsNote}
                onClick={() => receive.mutate()}
              >
                Confirm receipt
              </Button>
            </Stack>
          </Box>
        )}
      </Card>

      <ConfirmDialog
        open={confirmSend}
        onClose={() => setConfirmSend(false)}
        title={`Send ${t.number}?`}
        content={`The stock leaves ${t.from_location_name} now and is in transit until ${t.to_location_name} receives it.`}
        action={
          <Button variant="contained" loading={send.isPending} onClick={() => send.mutate()}>
            Send
          </Button>
        }
      />

      <Dialog open={cancelling} onClose={() => setCancelling(false)} fullWidth maxWidth="xs">
        <DialogTitle>
          {t.status === 'draft' ? 'Cancel this draft?' : 'Cancel this transfer?'}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2, color: 'text.secondary' }}>
            {t.status === 'sent'
              ? `The stock goes back to ${t.from_location_name}.`
              : 'Nothing has moved yet.'}
          </Typography>
          <TextField
            fullWidth
            autoFocus
            label={t.status === 'sent' ? 'Reason (required)' : 'Reason'}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />
        </DialogContent>
        <DialogActions>
          <Button variant="outlined" color="inherit" onClick={() => setCancelling(false)}>
            Keep it
          </Button>
          <Button
            variant="contained"
            color="error"
            loading={cancel.isPending}
            disabled={t.status === 'sent' && !cancelReason.trim()}
            onClick={() => cancel.mutate()}
          >
            Cancel transfer
          </Button>
        </DialogActions>
      </Dialog>
    </DashboardContent>
  );
}
