import { useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import ToggleButton from '@mui/material/ToggleButton';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';

import { useCurrencies } from 'src/hooks';
import { tKey, useTranslate } from 'src/locales';
import { salePayload, requiredApprovals } from 'src/pos/cart';
import { dueIn, settle, changeIn, tenderFor } from 'src/pos/payment';
import { completeSale, getErrorMessage, PAYMENT_METHODS } from 'src/api';

import { Iconify } from 'src/components/iconify';

import { usePermissions } from 'src/auth/hooks';

import { MoneyField } from './pos-register-dialogs';
import { ApprovalCancelled, useManagerApproval } from '../till/manager-approval';

// ----------------------------------------------------------------------

const APPROVAL_REASONS = {
  'pos.discount.apply': tKey('Give a discount'),
  'pos.discount.override_limit': tKey('Discount above the limit'),
  'pos.price.override': tKey('Change a price'),
};

/**
 * Take payment for the cart. Calls complete_sale with the cart's id: if the connection
 * drops, "Try again" sends the same sale and can't charge it twice.
 * onDone(summary) after the sale is completed.
 */
export function PaymentDialog({ cart, priced, context, onClose, onDone }) {
  const { t } = useTranslate('till');
  const { currencies, byCode, base, format } = useCurrencies();
  const { can } = usePermissions();
  const approval = useManagerApproval();

  const [payments, setPayments] = useState([]);
  const [change, setChange] = useState([]);
  const [method, setMethod] = useState('cash');
  const [currency, setCurrency] = useState(base?.code ?? 'USD');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');

  const total = priced.total;
  const state = useMemo(
    () => settle({ totalBase: total, payments, change, byCode, baseDecimals: base?.decimals ?? 2 }),
    [total, payments, change, byCode, base]
  );

  const current = byCode[currency];
  const dueHere = tenderFor(method, state.dueBase, current);

  const addPayment = (value) => {
    const n = Number(value);
    if (!(n > 0) || !current) return;
    setPayments((p) => [...p, { method, currency, amount: n, reference: reference.trim() }]);
    setAmount('');
    setReference('');
  };

  // change still to hand back once the change rows are counted
  const changeLeftBase = state.overBase;

  const complete = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const approvals = {};
      const needed = requiredApprovals(priced, {
        can,
        maxDiscountPercent: Number(context.me?.max_discount_percent ?? 0),
      });
      // one approval per permission, asked for right before sending (they expire in 2 minutes)

      for (const permission of needed) {
        const result = await approval.ensure(
          permission,
          APPROVAL_REASONS[permission] ? t(APPROVAL_REASONS[permission]) : permission
        );
        if (result.approvalId) approvals[permission] = result.approvalId;
      }
      return completeSale(salePayload(cart, priced, { payments, change, approvals }));
    },
    onSuccess: (summary) => onDone(summary),
  });

  const error =
    complete.error && !(complete.error instanceof ApprovalCancelled) ? complete.error : null;

  return (
    <Dialog open fullWidth maxWidth="md" onClose={complete.isPending ? undefined : onClose}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'baseline', gap: 2 }}>
        {t('Pay')}
        <Typography variant="h4" component="span" sx={{ ml: 'auto' }}>
          {format(total, base?.code)}
        </Typography>
      </DialogTitle>
      <DialogContent>
        <Box sx={{ gap: 3, display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
          {/* tender */}
          <Stack spacing={2}>
            <ToggleButtonGroup
              exclusive
              fullWidth
              value={method}
              onChange={(_e, v) => v && setMethod(v)}
            >
              {Object.entries(PAYMENT_METHODS).map(([key, m]) => (
                <ToggleButton
                  key={key}
                  value={key}
                  sx={{ gap: 0.75, flexDirection: 'column', py: 1 }}
                >
                  <Iconify icon={m.icon} width={22} />
                  <Typography variant="caption">{t(m.label)}</Typography>
                </ToggleButton>
              ))}
            </ToggleButtonGroup>

            <ToggleButtonGroup
              exclusive
              fullWidth
              value={currency}
              onChange={(_e, v) => v && setCurrency(v)}
            >
              {currencies.map((c) => (
                <ToggleButton key={c.code} value={c.code}>
                  {c.code}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>

            <Box
              component="form"
              onSubmit={(e) => {
                e.preventDefault();
                addPayment(amount || dueHere);
              }}
              sx={{ gap: 1, display: 'flex' }}
            >
              <MoneyField
                fullWidth
                autoFocus
                label={t('Amount in {{currency}}', { currency })}
                currency={current}
                value={amount}
                placeholder={dueHere ? String(dueHere) : ''}
                onChange={setAmount}
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <Button
                type="submit"
                variant="contained"
                disabled={!(Number(amount) > 0) && !dueHere}
              >
                {t('Add')}
              </Button>
            </Box>
            {method !== 'cash' && (
              <TextField
                size="small"
                label={t('Reference (optional)')}
                placeholder={t('Last 4 digits, transfer no…')}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            )}
            {state.dueBase > 0 && (
              <Box sx={{ gap: 1, display: 'flex', flexWrap: 'wrap' }}>
                {currencies.map((c) => (
                  <Button
                    key={c.code}
                    variant="outlined"
                    color="inherit"
                    onClick={() => {
                      setCurrency(c.code);
                      setPayments((p) => [
                        ...p,
                        {
                          method,
                          currency: c.code,
                          amount: tenderFor(method, state.dueBase, c),
                          reference: reference.trim(),
                        },
                      ]);
                      setReference('');
                    }}
                  >
                    {t('Exact {{amount}}', {
                      amount: format(tenderFor(method, state.dueBase, c), c.code),
                    })}
                  </Button>
                ))}
              </Box>
            )}
          </Stack>

          {/* where it stands */}
          <Stack spacing={1.5}>
            <Card variant="outlined" sx={{ p: 2 }}>
              <Typography variant="overline" sx={{ color: 'text.secondary' }}>
                {t('Total')}
              </Typography>
              {currencies.map((c) => (
                <Box key={c.code} sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2">{c.code}</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {format(c.isBase ? total : dueIn(total, c), c.code)}
                  </Typography>
                </Box>
              ))}
            </Card>

            {payments.map((p, i) => (
              <Box
                key={`${p.method}-${p.currency}-${i}`}
                sx={{ gap: 1, display: 'flex', alignItems: 'center' }}
              >
                <Iconify
                  icon={PAYMENT_METHODS[p.method].icon}
                  width={20}
                  sx={{ color: 'text.secondary' }}
                />
                <Typography variant="body2" sx={{ flex: 1 }}>
                  {t(PAYMENT_METHODS[p.method].label)}
                  {p.reference ? ` · ${p.reference}` : ''}
                </Typography>
                <Typography variant="subtitle2">{format(p.amount, p.currency)}</Typography>
                <IconButton
                  size="small"
                  aria-label={t('Remove payment')}
                  onClick={() => {
                    setPayments((list) => list.filter((_x, j) => j !== i));
                    setChange([]);
                  }}
                >
                  <Iconify icon="mingcute:close-line" width={16} />
                </IconButton>
              </Box>
            ))}

            <Divider />

            {state.dueBase > 0 && (
              <Box>
                <Typography variant="subtitle2" sx={{ color: 'warning.main' }}>
                  {t('Still due')}
                </Typography>
                {currencies.map((c) => (
                  <Typography key={c.code} variant="h6">
                    {format(dueIn(state.dueBase, c), c.code)}
                  </Typography>
                ))}
              </Box>
            )}

            {(changeLeftBase > 0 || change.length > 0) && (
              <Box>
                <Typography variant="subtitle2" sx={{ color: 'success.main' }}>
                  {t('Change')}
                </Typography>
                {change.map((c, i) => (
                  <Box
                    key={`${c.currency}-${i}`}
                    sx={{ gap: 1, display: 'flex', alignItems: 'center' }}
                  >
                    <Typography variant="h6" sx={{ flex: 1 }}>
                      {format(c.amount, c.currency)}
                    </Typography>
                    <IconButton
                      size="small"
                      aria-label={t('Remove change')}
                      onClick={() => setChange((list) => list.filter((_x, j) => j !== i))}
                    >
                      <Iconify icon="mingcute:close-line" width={16} />
                    </IconButton>
                  </Box>
                ))}
                {changeLeftBase > 0 && (
                  <Box sx={{ mt: 1, gap: 1, display: 'flex', flexWrap: 'wrap' }}>
                    {currencies.map((c) =>
                      changeIn(changeLeftBase, c) > 0 ? (
                        <Button
                          key={c.code}
                          variant="soft"
                          color="success"
                          onClick={() =>
                            setChange((list) => [
                              ...list,
                              { currency: c.code, amount: changeIn(changeLeftBase, c) },
                            ])
                          }
                        >
                          {t('Give {{amount}}', {
                            amount: format(changeIn(changeLeftBase, c), c.code),
                          })}
                        </Button>
                      ) : null
                    )}
                  </Box>
                )}
              </Box>
            )}

            {!state.changeFromCash && (
              <Alert severity="warning">{t('Change can only come out of cash.')}</Alert>
            )}
            {Math.abs(state.rounding) > 0 && state.isSettled && (
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {t('Cash rounding {{amount}}', { amount: format(state.rounding, base?.code) })}
              </Typography>
            )}
            {error && (
              <Alert severity="error">
                {getErrorMessage(error)}
                <Typography variant="caption" component="div">
                  {t(
                    'If the connection dropped, “Complete sale” again is safe: the sale can’t be made twice.'
                  )}
                </Typography>
              </Alert>
            )}
          </Stack>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={complete.isPending}>
          {t('Back to the cart')}
        </Button>
        <Button
          size="large"
          variant="contained"
          color="success"
          disabled={!state.isSettled}
          loading={complete.isPending}
          onClick={() => complete.mutate()}
          startIcon={<Iconify icon="solar:check-circle-bold" />}
        >
          {t('Complete sale')}
        </Button>
      </DialogActions>
      {approval.dialog}
    </Dialog>
  );
}
