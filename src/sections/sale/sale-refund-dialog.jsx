import { useMutation } from '@tanstack/react-query';
import { useMemo, useState, useEffect } from 'react';

import Box from '@mui/material/Box';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import Checkbox from '@mui/material/Checkbox';
import MenuItem from '@mui/material/MenuItem';
import TableRow from '@mui/material/TableRow';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { hardware } from 'src/hardware';
import { useCurrencies } from 'src/hooks';
import { useTranslate } from 'src/locales';
import { refundSale, isTillDevice, getErrorMessage } from 'src/api';
import {
  atSaleRates,
  priceRefund,
  settleRefund,
  refundableQty,
  refundTenderFor,
  suggestRefundTender,
} from 'src/pos/refund';

import { Iconify } from 'src/components/iconify';

import { formatQty } from 'src/sections/inventory/stock-utils';
import { ApprovalCancelled } from 'src/sections/till/manager-approval';

import { METHOD_LABELS } from './sale-utils';

// ----------------------------------------------------------------------

const newId = () =>
  globalThis.crypto?.randomUUID?.() ??
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r % 4) + 8).toString(16);
  });

/**
 * Refund some or all of a sale: quantities per line, restock, how the money goes back
 * (method + currency at the sale's rates), reason. Asks for a manager when needed.
 */
export function SaleRefundDialog({ detail, approval, onClose, onDone }) {
  const { t } = useTranslate('sales');
  const { sale, items, payments } = detail;
  const { byCode: todayByCode, currencies, format } = useCurrencies();
  const byCode = useMemo(() => atSaleRates(todayByCode, sale.rates), [todayByCode, sale.rates]);
  const decimals = byCode[sale.currency]?.decimals ?? 2;
  const cashAllowed = isTillDevice();

  const [refundId] = useState(newId);
  const [quantities, setQuantities] = useState({});
  const [restock, setRestock] = useState(() =>
    Object.fromEntries(items.map((i) => [i.id, !!i.stocked]))
  );
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [tenders, setTenders] = useState(() => [
    { ...suggestRefundTender(payments, { cashAllowed, baseCode: sale.currency }), amount: '' },
  ]);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState(null);

  const priced = priceRefund(items, quantities, decimals);

  const amountFor = (tender, total) =>
    total > 0 && byCode[tender.currency]
      ? String(refundTenderFor(tender.method, total, byCode[tender.currency]))
      : '';

  // one untouched tender follows the refund total
  useEffect(() => {
    if (touched) return;
    setTenders((list) =>
      list.length === 1 ? [{ ...list[0], amount: amountFor(list[0], priced.total) }] : list
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priced.total, touched, byCode]);

  const paid = tenders
    .filter((tender) => Number(tender.amount) > 0)
    .map((tender) => ({
      method: tender.method,
      currency: tender.currency,
      amount: Number(tender.amount),
      reference: tender.reference?.trim() || null,
    }));
  const settlement = settleRefund({
    totalBase: priced.total,
    tenders: paid,
    byCode,
    baseDecimals: decimals,
  });

  const setTender = (index, changes) => {
    setTenders((list) =>
      list.map((tender, i) => {
        if (i !== index) return tender;
        const next = { ...tender, ...changes };
        if (!touched && !('amount' in changes)) next.amount = amountFor(next, priced.total);
        return next;
      })
    );
    if ('amount' in changes) setTouched(true);
  };

  const refundAll = () =>
    setQuantities(Object.fromEntries(items.map((i) => [i.id, String(refundableQty(i))])));

  const submit = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const { approvalId } = await approval.ensure(
        'sales.refund',
        t('Refund {{amount}} on {{number}}.', {
          amount: format(priced.total, sale.currency),
          number: sale.number,
        })
      );
      return refundSale({
        id: refundId,
        sale_id: sale.id,
        reason: reason.trim(),
        note: note.trim() || null,
        items: priced.lines.map((l) => ({
          sale_item_id: l.id,
          quantity: l.quantity,
          restock: !!restock[l.id],
        })),
        payments: paid,
        approvals: approvalId ? { 'sales.refund': approvalId } : {},
        expected_total: priced.total,
      });
    },
    onSuccess: (summary) => {
      if (paid.some((p) => p.method === 'cash')) hardware.openDrawer();
      onDone(summary);
    },
    onError: (e) => {
      if (!(e instanceof ApprovalCancelled)) setError(getErrorMessage(e));
    },
  });

  const ready =
    priced.lines.length > 0 &&
    !priced.errors.length &&
    reason.trim() &&
    (priced.total === 0 ? paid.length === 0 : settlement.isSettled);

  const otherRates = Object.entries(sale.rates ?? {}).filter(([code]) => code !== sale.currency);

  // priceRefund's errors are in English: say the same in the screen's language
  const tooMany = items.filter((item) => (Number(quantities[item.id]) || 0) > refundableQty(item));

  return (
    <Dialog open fullWidth maxWidth="md" onClose={submit.isPending ? undefined : onClose}>
      <DialogTitle>{t('Refund {{number}}', { number: sale.number })}</DialogTitle>
      <DialogContent>
        <Stack spacing={3} sx={{ pt: 1 }}>
          <Box>
            <Box sx={{ mb: 1, display: 'flex', alignItems: 'center' }}>
              <Typography variant="subtitle2" sx={{ flex: 1 }}>
                {t('What comes back')}
              </Typography>
              <Button size="small" onClick={refundAll}>
                {t('Refund everything left')}
              </Button>
            </Box>
            <Box sx={{ overflowX: 'auto' }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t('Item')}</TableCell>
                    <TableCell align="right">{t('Sold')}</TableCell>
                    <TableCell align="right" sx={{ width: 110 }}>
                      {t('Refund')}
                    </TableCell>
                    <TableCell align="center">{t('Back in stock')}</TableCell>
                    <TableCell align="right">{t('Amount')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((item) => {
                    const left = refundableQty(item);
                    const line = priced.lines.find((l) => l.id === item.id);
                    return (
                      <TableRow key={item.id}>
                        <TableCell>
                          <Typography variant="body2">
                            {item.variant_title
                              ? `${item.name} · ${item.variant_title}`
                              : item.name}
                          </Typography>
                          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            {format(item.total, sale.currency)}
                            {Number(item.refunded_quantity) > 0 &&
                              ` · ${t('{{quantity}} refunded before', {
                                quantity: formatQty(item.refunded_quantity),
                              })}`}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">{formatQty(item.quantity)}</TableCell>
                        <TableCell align="right">
                          <TextField
                            size="small"
                            type="number"
                            disabled={left <= 0}
                            value={quantities[item.id] ?? ''}
                            placeholder="0"
                            onChange={(e) =>
                              setQuantities((q) => ({ ...q, [item.id]: e.target.value }))
                            }
                            slotProps={{
                              htmlInput: {
                                min: 0,
                                max: left,
                                step: 'any',
                                'aria-label': t('Quantity of {{name}} to refund', {
                                  name: item.name,
                                }),
                              },
                            }}
                            sx={{ width: 90 }}
                          />
                        </TableCell>
                        <TableCell align="center">
                          {item.stocked ? (
                            <Checkbox
                              size="small"
                              checked={!!restock[item.id]}
                              onChange={(e) =>
                                setRestock((r) => ({ ...r, [item.id]: e.target.checked }))
                              }
                              slotProps={{
                                input: {
                                  'aria-label': t('Put {{name}} back in stock', {
                                    name: item.name,
                                  }),
                                },
                              }}
                            />
                          ) : (
                            <Typography variant="caption" sx={{ color: 'text.disabled' }}>
                              {item.product_type === 'service' ? t('Service') : t('Not stocked')}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell align="right">
                          {line ? format(line.amount, sale.currency) : '—'}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Box>
            {tooMany.map((item) => (
              <Alert key={item.id} severity="error" sx={{ mt: 1 }}>
                {t('{{name}}: only {{left}} left to refund.', {
                  name: item.name,
                  left: formatQty(refundableQty(item)),
                })}
              </Alert>
            ))}
            <Typography variant="h6" sx={{ mt: 1.5, textAlign: 'right' }}>
              {t('To refund: {{amount}}', { amount: format(priced.total, sale.currency) })}
            </Typography>
          </Box>

          <Divider sx={{ borderStyle: 'dashed' }} />

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              {t('Money given back')}
            </Typography>
            <Stack spacing={1.5}>
              {tenders.map((tender, index) => (
                <Box
                  key={index}
                  sx={{ gap: 1.5, display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}
                >
                  <TextField
                    select
                    size="small"
                    label={t('Method')}
                    value={tender.method}
                    onChange={(e) => setTender(index, { method: e.target.value })}
                    sx={{ width: 130 }}
                  >
                    {Object.entries(METHOD_LABELS).map(([value, label]) => (
                      <MenuItem
                        key={value}
                        value={value}
                        disabled={value === 'cash' && !cashAllowed}
                      >
                        {t(label)}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    select
                    size="small"
                    label={t('Currency')}
                    value={tender.currency}
                    onChange={(e) => setTender(index, { currency: e.target.value })}
                    sx={{ width: 110 }}
                  >
                    {currencies.map((c) => (
                      <MenuItem key={c.code} value={c.code}>
                        {c.code}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    size="small"
                    type="number"
                    label={t('Amount')}
                    value={tender.amount}
                    onChange={(e) => setTender(index, { amount: e.target.value })}
                    slotProps={{ htmlInput: { min: 0, step: 'any' } }}
                    sx={{ width: 160 }}
                  />
                  {tender.method !== 'cash' && (
                    <TextField
                      size="small"
                      label={t('Reference')}
                      value={tender.reference ?? ''}
                      onChange={(e) => setTender(index, { reference: e.target.value })}
                      sx={{ flex: 1, minWidth: 140 }}
                    />
                  )}
                  {tenders.length > 1 && (
                    <IconButton
                      aria-label={t('Remove this tender')}
                      onClick={() => {
                        setTouched(true);
                        setTenders((list) => list.filter((_, i) => i !== index));
                      }}
                    >
                      <Iconify icon="mingcute:close-line" />
                    </IconButton>
                  )}
                </Box>
              ))}
            </Stack>
            <Box sx={{ mt: 1, gap: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>
              <Button
                size="small"
                startIcon={<Iconify icon="mingcute:add-line" />}
                onClick={() => {
                  setTouched(true);
                  setTenders((list) => [
                    ...list,
                    {
                      ...list[list.length - 1],
                      amount:
                        settlement.dueBase > 0
                          ? amountFor(list[list.length - 1], settlement.dueBase)
                          : '',
                      reference: '',
                    },
                  ]);
                }}
              >
                {t('Split')}
              </Button>
              {otherRates.length > 0 && (
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {t('At the sale’s rate: {{rates}}', {
                    rates: otherRates
                      .map(([code, rate]) =>
                        t('1 {{base}} = {{rate}} {{code}}', {
                          base: sale.currency,
                          rate: formatQty(rate),
                          code,
                        })
                      )
                      .join(' · '),
                  })}
                </Typography>
              )}
            </Box>
            {!cashAllowed && (
              <Alert severity="info" sx={{ mt: 1.5 }}>
                {t(
                  'Cash refunds come out of a till: do them on a registered till with an open session. From here, refund by card, transfer or other.'
                )}
              </Alert>
            )}
            {priced.total > 0 && settlement.dueBase > 0 && (
              <Alert severity="warning" sx={{ mt: 1.5 }}>
                {t('{{amount}} more to give back.', {
                  amount: format(settlement.dueBase, sale.currency),
                })}
              </Alert>
            )}
            {priced.total > 0 && settlement.overBase > 0 && (
              <Alert severity="warning" sx={{ mt: 1.5 }}>
                {t('That gives back {{amount}} too much.', {
                  amount: format(settlement.overBase, sale.currency),
                })}
              </Alert>
            )}
          </Box>

          <Divider sx={{ borderStyle: 'dashed' }} />

          <TextField
            required
            label={t('Reason')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('e.g. Wrong size, allergic reaction')}
            slotProps={{ htmlInput: { maxLength: 200 } }}
          />
          <TextField
            label={t('Note')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            multiline
            minRows={2}
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />

          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose} disabled={submit.isPending}>
          {t('Cancel')}
        </Button>
        <Button
          variant="contained"
          color="warning"
          disabled={!ready}
          loading={submit.isPending}
          onClick={() => {
            setError(null);
            submit.mutate();
          }}
        >
          {t('Refund {{amount}}', { amount: format(priced.total, sale.currency) })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
