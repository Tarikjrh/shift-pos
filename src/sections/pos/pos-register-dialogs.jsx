import i18next from 'i18next';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Chip from '@mui/material/Chip';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import ToggleButton from '@mui/material/ToggleButton';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import InputAdornment from '@mui/material/InputAdornment';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';

import { hardware } from 'src/hardware';
import { useCurrencies } from 'src/hooks';
import { tKey, useTranslate } from 'src/locales';
import {
  posKeys,
  getErrorMessage,
  registerCashMove,
  openRegisterSession,
  closeRegisterSession,
} from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { receiptTranslator } from './receipt-i18n';
import { buildSessionReportHtml } from './receipt-html';

// ----------------------------------------------------------------------

const toNumber = (v) => (v === '' || v === null || v === undefined ? null : Number(v));

/** A money field with the currency code at the end. */
export function MoneyField({ currency, value, onChange, ...other }) {
  return (
    <TextField
      type="number"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      slotProps={{
        htmlInput: { min: 0, step: currency ? currency.cashRounding : 'any', inputMode: 'decimal' },
        input: { endAdornment: <InputAdornment position="end">{currency?.code}</InputAdornment> },
      }}
      {...other}
    />
  );
}

/** Prints an X/Z report (in the language of the person printing it). */
export async function printSessionReport(report, currencies) {
  const { paperWidth } = await hardware.getSettings();
  const html = buildSessionReportHtml(report, {
    ...(await receiptTranslator(i18next.language)),
    width: paperWidth,
    currencies: currencies.map((c) => ({
      code: c.code,
      symbol: c.symbol,
      decimals: c.decimals,
      cash_rounding: c.cashRounding,
    })),
  });
  await hardware.printReceipt(html);
}

// ----------------------------------------------------------------------

/** Shown while the till is closed: count the float into the drawer and open. */
export function OpenTillCard({ canOpen }) {
  const { t } = useTranslate('till');
  const queryClient = useQueryClient();
  const { currencies, isPending: loadingCurrencies } = useCurrencies();
  const [floats, setFloats] = useState({});
  const [note, setNote] = useState('');

  const open = useMutation({
    mutationFn: () =>
      openRegisterSession({
        floats: Object.entries(floats)
          .filter(([, v]) => Number(v) > 0)
          .map(([currency, amount]) => ({ currency, amount: Number(amount) })),
        note,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: posKeys.context });
      toast.success(t('Till open'));
    },
  });

  return (
    <Card sx={{ p: 4, width: 1, maxWidth: 480 }}>
      <Stack spacing={2.5}>
        <Box>
          <Typography variant="h5">{t('Open the till')}</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
            {t('Count the cash you start with (the float) in each currency.')}
          </Typography>
        </Box>
        {!canOpen && (
          <Alert severity="info">
            {t('Opening the till needs the “pos.register.open_close” permission.')}
          </Alert>
        )}
        {currencies.map((c) => (
          <MoneyField
            key={c.code}
            label={t('Float in {{currency}}', { currency: c.code })}
            currency={c}
            value={floats[c.code] ?? ''}
            onChange={(v) => setFloats((f) => ({ ...f, [c.code]: v }))}
            disabled={!canOpen}
          />
        ))}
        <TextField
          label={t('Note')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={!canOpen}
        />
        <Button
          size="large"
          variant="contained"
          disabled={!canOpen || loadingCurrencies}
          loading={open.isPending}
          onClick={() => open.mutate()}
          startIcon={<Iconify icon="solar:wad-of-money-bold" />}
        >
          {t('Open till')}
        </Button>
      </Stack>
    </Card>
  );
}

// ----------------------------------------------------------------------

const CASH_REASONS = {
  in: [tKey('Float top-up'), tKey('Change from the bank')],
  out: [tKey('Bank deposit'), tKey('Petty cash'), tKey('Paid a supplier')],
};

export function CashMoveDialog({ onClose }) {
  const { t } = useTranslate('till');
  const queryClient = useQueryClient();
  const { currencies, base } = useCurrencies();
  const [direction, setDirection] = useState('out');
  const [currency, setCurrency] = useState(base?.code ?? 'USD');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');

  const save = useMutation({
    mutationFn: () =>
      registerCashMove({
        currency,
        amount: (direction === 'out' ? -1 : 1) * Number(amount),
        reason,
        note,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: posKeys.context });
      toast.success(direction === 'out' ? t('Cash taken out') : t('Cash put in'));
      hardware.openDrawer();
      onClose();
    },
  });

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <DialogTitle>{t('Cash in / out')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          <ToggleButtonGroup
            exclusive
            fullWidth
            value={direction}
            onChange={(_e, v) => v && setDirection(v)}
          >
            <ToggleButton value="out">{t('Take out')}</ToggleButton>
            <ToggleButton value="in">{t('Put in')}</ToggleButton>
          </ToggleButtonGroup>
          <Box sx={{ gap: 2, display: 'grid', gridTemplateColumns: '110px 1fr' }}>
            <TextField
              select
              label={t('Currency')}
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {currencies.map((c) => (
                <MenuItem key={c.code} value={c.code}>
                  {c.code}
                </MenuItem>
              ))}
            </TextField>
            <MoneyField
              label={t('Amount')}
              autoFocus
              currency={currencies.find((c) => c.code === currency)}
              value={amount}
              onChange={setAmount}
            />
          </Box>
          <Box>
            <TextField
              fullWidth
              label={t('Why')}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Box sx={{ mt: 1, gap: 1, display: 'flex', flexWrap: 'wrap' }}>
              {CASH_REASONS[direction].map((r) => (
                <Chip key={r} size="small" label={t(r)} onClick={() => setReason(t(r))} />
              ))}
            </Box>
          </Box>
          <TextField label={t('Note')} value={note} onChange={(e) => setNote(e.target.value)} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Cancel')}</Button>
        <Button
          variant="contained"
          disabled={!(Number(amount) > 0) || !reason.trim()}
          loading={save.isPending}
          onClick={() => save.mutate()}
        >
          {direction === 'out' ? t('Take out') : t('Put in')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ----------------------------------------------------------------------

/** Count each currency in the drawer, close, print the Z report. */
export function CloseTillDialog({ session, onClose }) {
  const { t } = useTranslate('till');
  const queryClient = useQueryClient();
  const { currencies, byCode, format } = useCurrencies();
  const [counts, setCounts] = useState({});
  const [note, setNote] = useState('');
  const [closed, setClosed] = useState(null);

  const cash = session?.cash ?? [];

  const close = useMutation({
    mutationFn: () =>
      closeRegisterSession({
        counts: cash.map((c) => ({
          currency: c.currency,
          counted: toNumber(counts[c.currency]) ?? 0,
        })),
        note,
      }),
    onSuccess: (report) => {
      setClosed(report);
      queryClient.invalidateQueries({ queryKey: posKeys.all });
      toast.success(t('Till closed'));
      printSessionReport(report, currencies).catch(() => {});
    },
  });

  if (closed) {
    return (
      <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
        <DialogTitle>
          {t('Till closed · {{number}}', { number: closed.session.number })}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={1}>
            {closed.cash.map((c) => (
              <Box key={c.currency} sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography>{c.currency}</Typography>
                <Typography
                  sx={{
                    fontWeight: 600,
                    color:
                      Number(c.difference) < 0
                        ? 'error.main'
                        : Number(c.difference) > 0
                          ? 'warning.main'
                          : 'success.main',
                  }}
                >
                  {Number(c.difference) === 0
                    ? t('Right')
                    : Number(c.difference) < 0
                      ? t('Short {{amount}}', {
                          amount: format(Math.abs(c.difference), c.currency),
                        })
                      : t('Over {{amount}}', {
                          amount: format(Math.abs(c.difference), c.currency),
                        })}
                </Typography>
              </Box>
            ))}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => printSessionReport(closed, currencies)}>
            {t('Print Z report')}
          </Button>
          <Button variant="contained" onClick={onClose}>
            {t('Done')}
          </Button>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <DialogTitle>{t('Close the till')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t('Count the cash in the drawer, per currency. The Z report shows any difference.')}
          </Typography>
          {cash.map((c) => (
            <MoneyField
              key={c.currency}
              label={t('Counted {{currency}}', { currency: c.currency })}
              currency={byCode[c.currency]}
              value={counts[c.currency] ?? ''}
              onChange={(v) => setCounts((x) => ({ ...x, [c.currency]: v }))}
            />
          ))}
          <TextField
            label={t('Note')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            multiline
          />
          {close.error && <Alert severity="error">{getErrorMessage(close.error)}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Cancel')}</Button>
        <Button
          variant="contained"
          color="error"
          disabled={cash.some((c) => counts[c.currency] === undefined || counts[c.currency] === '')}
          loading={close.isPending}
          onClick={() => close.mutate()}
        >
          {t('Close till')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
