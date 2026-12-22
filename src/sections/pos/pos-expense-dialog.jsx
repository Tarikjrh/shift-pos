import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { fDate } from 'src/utils/format-time';

import { hardware } from 'src/hardware';
import { useCurrencies } from 'src/hooks';
import { useTranslate } from 'src/locales';
import {
  posKeys,
  expenseKeys,
  tillPayExpense,
  getErrorMessage,
  fetchTillUnpaidExpenses,
} from 'src/api';

import { toast } from 'src/components/snackbar';

import { convertAmount } from 'src/sections/expense/expense-utils';
import { useExpenseCategories } from 'src/sections/expense/expense-shared';
import { ApprovalCancelled, useManagerApproval } from 'src/sections/till/manager-approval';

import { usePermissions } from 'src/auth/hooks';

import { MoneyField } from './pos-register-dialogs';

// ----------------------------------------------------------------------

// the database's answers that a manager's approval (expenses.manage) can lift
const needsApproval = (error) =>
  error?.code === '42501' &&
  (/expenses\.till/.test(error.message ?? '') || /manager must approve/.test(error.message ?? ''));

/**
 * Pay an expense in cash from this till's drawer: a new one (recorded at this store today) or
 * an unpaid bill (for people who see expenses). The cash leaves the open session, so the
 * drawer count and the Z report stay right. Without expenses.till, or above the business's
 * limit, a manager approves with their PIN.
 */
export function PosExpenseDialog({ onClose }) {
  const { t } = useTranslate('expenses');
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const { currencies, base, byCode, format } = useCurrencies();
  const categories = useExpenseCategories();
  const approval = useManagerApproval();
  const seesBills = can('expenses.view');

  const [tab, setTab] = useState('new');
  const [bill, setBill] = useState(null);
  const [categoryId, setCategoryId] = useState('');
  const [payee, setPayee] = useState('');
  const [description, setDescription] = useState('');
  const [currency, setCurrency] = useState(base?.code ?? 'USD');
  const [amount, setAmount] = useState('');

  const bills = useQuery({
    queryKey: expenseKeys.tillUnpaid,
    queryFn: fetchTillUnpaidExpenses,
    enabled: seesBills,
  });

  const pickBill = (row) => {
    setBill(row);
    setCurrency(row.currency);
    setAmount(String(Number(row.amount)));
  };

  const changeCurrency = (code) => {
    setCurrency(code);
    if (tab === 'bill' && bill) {
      const converted =
        code === bill.currency
          ? Number(bill.amount)
          : convertAmount(bill.amount, byCode[bill.currency], byCode[code]);
      setAmount(converted != null ? String(converted) : '');
    }
  };

  const value = Number(amount);
  const ready = value > 0 && (tab === 'bill' ? !!bill : categoryId && payee.trim());

  const expense = () =>
    tab === 'bill'
      ? { id: bill.id, currency, amount: value }
      : {
          category_id: categoryId,
          payee: payee.trim(),
          description: description.trim() || null,
          currency,
          amount: value,
        };

  const pay = useMutation({
    mutationFn: async () => {
      try {
        return await tillPayExpense(expense());
      } catch (error) {
        if (!needsApproval(error)) throw error;
        const { approvalId } = await approval.request(
          'expenses.manage',
          t('Pay {{amount}} out of the drawer', { amount: format(value, currency) })
        );
        return tillPayExpense(expense(), { 'expenses.manage': approvalId });
      }
    },
    meta: { silent: true },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: posKeys.context });
      queryClient.invalidateQueries({ queryKey: expenseKeys.all });
      toast.success(
        t('{{number}} paid: take {{amount}} out of the drawer', {
          number: result.expense.number,
          amount: format(value, currency),
        })
      );
      hardware.openDrawer();
      onClose();
    },
  });

  const error = pay.error && !(pay.error instanceof ApprovalCancelled) ? pay.error : null;

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle>{t('Pay an expense from the drawer')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5}>
          {seesBills && (
            <Tabs value={tab} onChange={(_e, v) => setTab(v)}>
              <Tab value="new" label={t('New expense')} />
              <Tab value="bill" label={t('Unpaid bills ({{n}})', { n: bills.data?.length ?? 0 })} />
            </Tabs>
          )}
          {error && <Alert severity="error">{getErrorMessage(error)}</Alert>}

          {tab === 'new' ? (
            <>
              <TextField
                select
                required
                label={t('Category')}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                {categories.active.map((c) => (
                  <MenuItem key={c.id} value={c.id} sx={{ paddingInlineStart: 2 + c.depth * 2 }}>
                    {categories.label(c.name)}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                required
                label={t('Paid to')}
                value={payee}
                onChange={(e) => setPayee(e.target.value)}
                slotProps={{ htmlInput: { maxLength: 120 } }}
              />
              <TextField
                label={t('Description')}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                slotProps={{ htmlInput: { maxLength: 500 } }}
              />
            </>
          ) : bills.error ? (
            <Alert severity="error">{getErrorMessage(bills.error)}</Alert>
          ) : (bills.data ?? []).length === 0 ? (
            <Typography variant="body2" sx={{ color: 'text.secondary', py: 2 }}>
              {t('No unpaid bills for this store.')}
            </Typography>
          ) : (
            <Stack spacing={1} sx={{ maxHeight: 280, overflowY: 'auto' }}>
              {bills.data.map((row) => (
                <ButtonBase
                  key={row.id}
                  onClick={() => pickBill(row)}
                  sx={{
                    p: 1.5,
                    gap: 2,
                    display: 'flex',
                    borderRadius: 1,
                    textAlign: 'start',
                    justifyContent: 'space-between',
                    border: (theme) =>
                      `1px solid ${bill?.id === row.id ? theme.vars.palette.primary.main : theme.vars.palette.divider}`,
                    bgcolor: bill?.id === row.id ? 'action.selected' : 'transparent',
                  }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="subtitle2" noWrap>
                      {row.payee}
                    </Typography>
                    <Typography
                      variant="caption"
                      component="div"
                      noWrap
                      sx={{ color: 'text.secondary' }}
                    >
                      {[row.number, categories.label(row.category_name), row.description]
                        .filter(Boolean)
                        .join(' · ')}
                    </Typography>
                  </Box>
                  <Box sx={{ textAlign: 'end', flexShrink: 0 }}>
                    <Typography variant="subtitle2">{format(row.amount, row.currency)}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {t('Due {{date}}', { date: fDate(row.due_on) })}
                    </Typography>
                  </Box>
                </ButtonBase>
              ))}
            </Stack>
          )}

          {(tab === 'new' || bill) && (
            <Box sx={{ gap: 2, display: 'grid', gridTemplateColumns: '110px 1fr' }}>
              <TextField
                select
                label={t('Currency')}
                value={currency}
                onChange={(e) => changeCurrency(e.target.value)}
              >
                {currencies.map((c) => (
                  <MenuItem key={c.code} value={c.code}>
                    {c.code}
                  </MenuItem>
                ))}
              </TextField>
              <MoneyField
                label={t('Cash out of the drawer')}
                currency={byCode[currency]}
                value={amount}
                onChange={setAmount}
                helperText={
                  tab === 'bill' && bill && currency !== bill.currency
                    ? t('At today’s rate; change it to what was paid')
                    : null
                }
              />
            </Box>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Cancel')}</Button>
        <Button
          variant="contained"
          disabled={!ready}
          loading={pay.isPending}
          onClick={() => pay.mutate()}
        >
          {t('Pay from the drawer')}
        </Button>
      </DialogActions>
      {approval.dialog}
    </Dialog>
  );
}
