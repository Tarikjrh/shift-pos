import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { useCurrencies } from 'src/hooks';
import { useTranslate } from 'src/locales';
import { payExpense, voidExpense, expenseKeys, getErrorMessage } from 'src/api';

import { toast } from 'src/components/snackbar';

import { toDateString, convertAmount, EXPENSE_METHODS } from './expense-utils';

// ----------------------------------------------------------------------

/** Mark an unpaid expense paid (from the back office: not from a till's drawer). */
export function ExpensePayDialog({ expense, onClose }) {
  const { t } = useTranslate('expenses');
  const queryClient = useQueryClient();
  const { currencies, byCode, format } = useCurrencies();
  const today = toDateString(new Date());

  const [method, setMethod] = useState('transfer');
  const [paidOn, setPaidOn] = useState(today);
  const [currency, setCurrency] = useState(expense.currency);
  const [amount, setAmount] = useState(String(Number(expense.amount)));
  const [reference, setReference] = useState('');

  const value = Number(amount);
  const ready = method && paidOn && value > 0;

  const changeCurrency = (code) => {
    setCurrency(code);
    const converted =
      code === expense.currency
        ? Number(expense.amount)
        : convertAmount(expense.amount, byCode[expense.currency], byCode[code]);
    setAmount(converted != null ? String(converted) : '');
  };

  const pay = useMutation({
    mutationFn: () =>
      payExpense(expense.id, {
        method,
        paid_on: paidOn,
        currency,
        amount: value,
        reference: reference.trim() || null,
      }),
    meta: { silent: true },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: expenseKeys.all });
      toast.success(t('{{number}} paid', { number: expense.number }));
      onClose();
    },
  });

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) pay.mutate();
        }}
      >
        <DialogTitle>{t('Pay {{number}}', { number: expense.number })}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {pay.error && <Alert severity="error">{getErrorMessage(pay.error)}</Alert>}
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {t('{{payee}}: {{amount}}', {
                payee: expense.payee,
                amount: format(expense.amount, expense.currency),
              })}
            </Typography>

            <TextField
              select
              label={t('Method')}
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              {Object.entries(EXPENSE_METHODS).map(([key, label]) => (
                <MenuItem key={key} value={key}>
                  {t(label)}
                </MenuItem>
              ))}
            </TextField>
            {method === 'cash' && (
              <Typography variant="caption" sx={{ color: 'text.secondary', mt: -1.5 }}>
                {t(
                  'Cash from a till’s drawer is paid at the till, so the drawer count stays right.'
                )}
              </Typography>
            )}

            <TextField
              required
              type="date"
              label={t('Paid on')}
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: today } }}
            />

            <Stack direction="row" spacing={2}>
              <TextField
                select
                label={t('Currency')}
                value={currency}
                onChange={(e) => changeCurrency(e.target.value)}
                sx={{ width: 120 }}
              >
                {currencies.map((c) => (
                  <MenuItem key={c.code} value={c.code}>
                    {c.code}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                required
                type="number"
                label={t('Amount paid')}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                sx={{ flex: 1 }}
                helperText={
                  currency !== expense.currency
                    ? t('At today’s rate; change it to what was paid')
                    : null
                }
                slotProps={{ htmlInput: { min: 0, step: 'any' } }}
              />
            </Stack>

            <TextField
              label={t('Payment reference')}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              helperText={t('Transfer or cheque number')}
              slotProps={{ htmlInput: { maxLength: 80 } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button type="submit" variant="contained" loading={pay.isPending} disabled={!ready}>
            {t('Mark as paid')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

// ----------------------------------------------------------------------

/** Void an expense, with a reason. Cash paid from a till that is still open goes back in its drawer. */
export function ExpenseVoidDialog({ expense, onClose }) {
  const { t } = useTranslate('expenses');
  const queryClient = useQueryClient();
  const { format } = useCurrencies();
  const [reason, setReason] = useState('');

  const run = useMutation({
    mutationFn: () => voidExpense(expense.id, reason.trim()),
    meta: { silent: true },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: expenseKeys.all });
      toast.success(
        result.cash_back
          ? t('{{number}} voided: put {{amount}} back in the drawer', {
              number: expense.number,
              amount: format(result.cash_back.amount, result.cash_back.currency),
            })
          : t('{{number}} voided', { number: expense.number })
      );
      onClose();
    },
  });

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (reason.trim()) run.mutate();
        }}
      >
        <DialogTitle>{t('Void {{number}}?', { number: expense.number })}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {run.error && <Alert severity="error">{getErrorMessage(run.error)}</Alert>}
            <Typography variant="body2">
              {expense.register_session_id
                ? t(
                    'It was paid from a till: while that till is open, the cash goes back in its drawer. Once it is closed, the drawer doesn’t change.'
                  )
                : t('A void expense stays in the list but no longer counts. It can’t be undone.')}
            </Typography>
            <TextField
              required
              autoFocus
              label={t('Reason')}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 200 } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button
            type="submit"
            variant="contained"
            color="error"
            loading={run.isPending}
            disabled={!reason.trim()}
          >
            {t('Void')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
