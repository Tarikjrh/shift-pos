import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';

import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { hardware } from 'src/hardware';
import { useCurrencies } from 'src/hooks';
import { voidSale, isTillDevice, getErrorMessage } from 'src/api';

import { ApprovalCancelled } from 'src/sections/till/manager-approval';

import { METHOD_LABELS } from './sale-utils';

// ----------------------------------------------------------------------

/** Cash the customer gets back per currency (cash paid - change). Mirrors private.sale_cash_back. */
export function cashBack(payments = [], change = []) {
  const totals = {};
  payments
    .filter((p) => p.method === 'cash')
    .forEach((p) => {
      totals[p.currency] = (totals[p.currency] ?? 0) + Number(p.amount);
    });
  change.forEach((c) => {
    totals[c.currency] = (totals[c.currency] ?? 0) - Number(c.amount);
  });
  return Object.entries(totals)
    .filter(([, amount]) => amount !== 0)
    .map(([currency, amount]) => ({ currency, amount }));
}

/** Void a sale (open till session only): everything is reversed. */
export function SaleVoidDialog({ detail, approval, onClose, onDone }) {
  const { sale, payments, change } = detail;
  const { format } = useCurrencies();
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);

  const back = cashBack(payments, change);
  const other = payments.filter((p) => p.method !== 'cash');

  const submit = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const { approvalId } = await approval.ensure('sales.void', `Void ${sale.number}.`);
      return voidSale({
        saleId: sale.id,
        reason: reason.trim(),
        approvals: approvalId ? { 'sales.void': approvalId } : {},
      });
    },
    onSuccess: (summary) => {
      if (summary?.cash_back?.length && isTillDevice()) hardware.openDrawer();
      onDone(summary);
    },
    onError: (e) => {
      if (!(e instanceof ApprovalCancelled)) setError(getErrorMessage(e));
    },
  });

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={submit.isPending ? undefined : onClose}>
      <DialogTitle>Void {sale.number}?</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            The sale is cancelled as if it never happened: stock goes back, the client loses the
            visit, and its cash leaves the till&apos;s expected cash.
          </Typography>
          {back.length > 0 && (
            <Alert severity="info">
              Hand back {back.map((b) => format(b.amount, b.currency)).join(' + ')} in cash.
            </Alert>
          )}
          {other.length > 0 && (
            <Alert severity="warning">
              Reverse{' '}
              {other
                .map(
                  (p) => `${METHOD_LABELS[p.method] ?? p.method} ${format(p.amount, p.currency)}`
                )
                .join(', ')}{' '}
              on the terminal or bank too: voiding here doesn&apos;t do it.
            </Alert>
          )}
          <TextField
            required
            autoFocus
            label="Reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Rang up the wrong items"
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose} disabled={submit.isPending}>
          Cancel
        </Button>
        <Button
          variant="contained"
          color="error"
          disabled={!reason.trim()}
          loading={submit.isPending}
          onClick={() => {
            setError(null);
            submit.mutate();
          }}
        >
          Void sale
        </Button>
      </DialogActions>
    </Dialog>
  );
}
