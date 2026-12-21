import { useState } from 'react';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Switch from '@mui/material/Switch';
import Divider from '@mui/material/Divider';
import Skeleton from '@mui/material/Skeleton';
import TableRow from '@mui/material/TableRow';
import MenuItem from '@mui/material/MenuItem';
import TableHead from '@mui/material/TableHead';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TextField from '@mui/material/TextField';
import CardHeader from '@mui/material/CardHeader';
import Typography from '@mui/material/Typography';
import CardContent from '@mui/material/CardContent';
import TablePagination from '@mui/material/TablePagination';
import FormControlLabel from '@mui/material/FormControlLabel';

import { fFromNow, fDateTime } from 'src/utils/format-time';

import { formatMoney } from 'src/money';
import { useTranslate } from 'src/locales';
import {
  staffKeys,
  currencyKeys,
  updateCurrency,
  fetchCurrencies,
  getErrorMessage,
  setExchangeRate,
  fetchRateHistory,
  fetchCurrentRates,
  fetchStaffNamesByUserId,
} from 'src/api';

import { toast } from 'src/components/snackbar';

import { usePermissions } from 'src/auth/hooks';

// ----------------------------------------------------------------------

const ROUNDING_OPTIONS = {
  LBP: [1000, 5000, 10000, 50000],
  default: [0.01, 0.05, 0.1, 1],
};

// keeps "+5.00%" in one piece inside Arabic text
const isolate = (text) => `\u2068${text}\u2069`;

export function SettingsCurrenciesView() {
  const { t } = useTranslate('settings');
  const {
    data: rates,
    isPending,
    error,
  } = useQuery({
    queryKey: currencyKeys.current,
    queryFn: fetchCurrentRates,
  });

  if (isPending) return <Skeleton variant="rounded" height={420} />;
  if (error) return <Alert severity="error">{getErrorMessage(error)}</Alert>;

  const base = rates.find((c) => c.isBase);
  const others = rates.filter((c) => !c.isBase);

  return (
    <Stack spacing={3}>
      <Alert severity="info" variant="outlined">
        {t(
          'Everything is priced in {{code}}. Rates below say how much of each currency equals 1 {{code}}. A new rate applies to new sales right away; past sales keep the rate they used.',
          { code: base?.code ?? '' }
        )}
      </Alert>

      {others.map((currency) => (
        <RateCard key={currency.code} currency={currency} base={base} />
      ))}

      <CurrencyOptionsCard />
    </Stack>
  );
}

// ----------------------------------------------------------------------

function RateCard({ currency, base }) {
  const { t } = useTranslate('settings');
  const queryClient = useQueryClient();
  const { can } = usePermissions();

  const [rate, setRate] = useState('');
  const [note, setNote] = useState('');
  const [page, setPage] = useState(0);

  const history = useQuery({
    queryKey: currencyKeys.history(currency.code, page),
    queryFn: () => fetchRateHistory({ code: currency.code, page }),
    placeholderData: keepPreviousData,
  });

  const userIds = (history.data?.rows ?? []).map((r) => r.created_by);
  const names = useQuery({
    queryKey: staffKeys.names(userIds),
    queryFn: () => fetchStaffNamesByUserId(userIds),
    enabled: userIds.length > 0 && can('staff.view'),
  });

  const parsed = Number(String(rate).replace(/,/g, ''));
  const isValid = rate !== '' && Number.isFinite(parsed) && parsed > 0;
  const change = currency.rate && isValid ? ((parsed - currency.rate) / currency.rate) * 100 : null;
  const pct = change == null ? '' : isolate(`${change > 0 ? '+' : ''}${change.toFixed(2)}%`);

  const save = useMutation({
    mutationFn: () => setExchangeRate({ code: currency.code, rate: parsed, note }),
    onSuccess: () => {
      setRate('');
      setNote('');
      setPage(0);
      queryClient.invalidateQueries({ queryKey: currencyKeys.all });
      toast.success(t('{{code}} rate updated', { code: currency.code }));
    },
  });

  return (
    <Card>
      <CardHeader
        title={`${currency.name} (${currency.code})`}
        subheader={
          !currency.rate
            ? t('No rate set yet')
            : names.data?.[currency.setBy]
              ? t('Set {{when}} by {{name}}', {
                  when: fFromNow(currency.effectiveFrom),
                  name: names.data[currency.setBy],
                })
              : t('Set {{when}}', { when: fFromNow(currency.effectiveFrom) })
        }
      />
      <CardContent>
        <Typography variant="h3" sx={{ mb: 3 }}>
          {currency.rate ? (
            <>
              1 {base.code} = {formatMoney(currency.rate, currency)}
            </>
          ) : (
            '—'
          )}
        </Typography>

        {can('rates.manage') && (
          <Box
            component="form"
            onSubmit={(event) => {
              event.preventDefault();
              if (isValid) save.mutate();
            }}
            sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'flex-start', mb: 3 }}
          >
            <TextField
              label={t('New rate ({{code}} per 1 {{base}})', {
                code: currency.code,
                base: base.code,
              })}
              value={rate}
              onChange={(event) => setRate(event.target.value)}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              error={rate !== '' && !isValid}
              helperText={
                change == null || Math.abs(change) < 0.01
                  ? ' '
                  : Math.abs(change) > 10
                    ? t('{{change}} vs current: double-check this', { change: pct })
                    : t('{{change}} vs current', { change: pct })
              }
              sx={{ width: { xs: 1, sm: 280 } }}
            />
            <TextField
              label={t('Note (optional)')}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              helperText=" "
              sx={{ flex: 1, minWidth: 200 }}
            />
            <Button
              type="submit"
              size="large"
              variant="contained"
              disabled={!isValid}
              loading={save.isPending}
              sx={{ mt: 0.5 }}
            >
              {t('Set rate')}
            </Button>
          </Box>
        )}

        <Divider sx={{ borderStyle: 'dashed', mb: 1 }} />
        <Typography variant="subtitle2" sx={{ my: 1.5 }}>
          {t('History')}
        </Typography>

        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>{t('Set at')}</TableCell>
              <TableCell align="right">{t('Rate')}</TableCell>
              <TableCell>{t('By')}</TableCell>
              <TableCell>{t('Note')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {(history.data?.rows ?? []).map((row) => (
              <TableRow key={row.id}>
                <TableCell>{fDateTime(row.effective_from)}</TableCell>
                <TableCell align="right">{formatMoney(Number(row.rate), currency)}</TableCell>
                <TableCell>
                  {names.data?.[row.created_by] ?? (row.created_by ? '—' : t('System'))}
                </TableCell>
                <TableCell sx={{ color: 'text.secondary' }}>{row.note}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <TablePagination
          component="div"
          count={history.data?.total ?? 0}
          page={page}
          rowsPerPage={10}
          rowsPerPageOptions={[10]}
          onPageChange={(_event, next) => setPage(next)}
        />
      </CardContent>
    </Card>
  );
}

// ----------------------------------------------------------------------

function CurrencyOptionsCard() {
  const { t } = useTranslate('settings');
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canManage = can('currencies.manage');

  const { data: currencies = [] } = useQuery({
    queryKey: currencyKeys.list,
    queryFn: fetchCurrencies,
  });

  const save = useMutation({
    mutationFn: updateCurrency,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: currencyKeys.all });
      toast.success(t('Currency updated'));
    },
  });

  return (
    <Card>
      <CardHeader
        title={t('Currencies')}
        subheader={t('Cash rounding is applied at the till when paying in that currency')}
      />
      <CardContent>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>{t('Currency')}</TableCell>
              <TableCell>{t('Cash rounding')}</TableCell>
              <TableCell align="right">{t('Active')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {currencies.map((c) => {
              const step = Number(c.cash_rounding);
              const options = ROUNDING_OPTIONS[c.code] ?? ROUNDING_OPTIONS.default;
              const currency = { code: c.code, decimals: c.decimals, symbol: c.symbol };
              return (
                <TableRow key={c.id}>
                  <TableCell>
                    <Typography variant="subtitle2">{c.code}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {c.name}
                      {c.is_base && ` · ${t('base currency')}`}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <TextField
                      select
                      size="small"
                      value={step}
                      disabled={!canManage || save.isPending}
                      onChange={(event) =>
                        save.mutate({ id: c.id, cash_rounding: Number(event.target.value) })
                      }
                      sx={{ minWidth: 160 }}
                    >
                      {[...new Set([...options, step])]
                        .sort((a, b) => a - b)
                        .map((option) => (
                          <MenuItem key={option} value={option}>
                            {formatMoney(option, { ...currency, decimals: option < 1 ? 2 : 0 })}
                          </MenuItem>
                        ))}
                    </TextField>
                  </TableCell>
                  <TableCell align="right">
                    <FormControlLabel
                      label=""
                      control={
                        <Switch
                          checked={c.is_active}
                          disabled={!canManage || c.is_base || save.isPending}
                          onChange={(event) =>
                            save.mutate({ id: c.id, is_active: event.target.checked })
                          }
                        />
                      }
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
