import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import InputAdornment from '@mui/material/InputAdornment';
import CircularProgress from '@mui/material/CircularProgress';

import { useCurrencies } from 'src/hooks';
import { splitErrors } from 'src/payroll';
import { useTranslate } from 'src/locales';
import {
  PAY_TYPES,
  payrollKeys,
  saveStaffPay,
  fetchStaffPay,
  commissionKeys,
  getErrorMessage,
  fetchStaffCommissionRule,
} from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

const num = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
const str = (v) => (v === null || v === undefined ? '' : String(Number(v)));

/** Pay setup + default commission of one staff member (payroll.run). */
export function StaffPayDialog({ staff, onClose }) {
  const { t } = useTranslate('staff');
  const queryClient = useQueryClient();
  const { currencies, base } = useCurrencies();

  const pay = useQuery({
    queryKey: payrollKeys.pay(staff.id),
    queryFn: () => fetchStaffPay(staff.id),
  });
  const rule = useQuery({
    queryKey: [...payrollKeys.pay(staff.id), 'rule'],
    queryFn: () => fetchStaffCommissionRule(staff.id),
  });

  const [form, setForm] = useState(null);

  useEffect(() => {
    if (form || pay.isPending || rule.isPending) return;
    const p = pay.data;
    setForm({
      pay_type: p?.pay_type ?? 'none',
      salary: str(p?.salary),
      hourly_rate: str(p?.hourly_rate),
      overtime_rate: str(p?.overtime_rate),
      split: (p?.pay_split ?? []).map((s) => ({
        currency: s.currency,
        percent: String(s.percent),
      })),
      note: p?.note ?? '',
      commission_type: rule.data?.rate_type ?? '',
      commission_rate: str(rule.data?.rate),
    });
  }, [form, pay.isPending, pay.data, rule.isPending, rule.data]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const split = (form?.split ?? []).map((s) => ({
    currency: s.currency,
    percent: Number(s.percent),
  }));
  const errors = form
    ? [
        ...(form.pay_type === 'salary' && form.salary === ''
          ? [t('Enter the monthly salary.')]
          : []),
        ...(form.pay_type === 'hourly' && form.hourly_rate === ''
          ? [t('Enter the hourly rate.')]
          : []),
        ...splitErrors(split),
        ...(form.commission_type === 'percent' && Number(form.commission_rate) > 100
          ? [t('A commission is at most 100%.')]
          : []),
        ...(form.commission_type && form.commission_rate === ''
          ? [t('Enter the commission.')]
          : []),
      ]
    : [];

  const save = useMutation({
    mutationFn: () =>
      saveStaffPay({
        pay: {
          id: pay.data?.id,
          staff_id: staff.id,
          pay_type: form.pay_type,
          salary: form.pay_type === 'salary' ? num(form.salary) : null,
          hourly_rate: form.pay_type === 'hourly' ? num(form.hourly_rate) : null,
          overtime_rate: form.pay_type === 'none' ? null : num(form.overtime_rate),
          pay_split: split,
          note: form.note.trim(),
        },
        commission: form.commission_type
          ? { rate_type: form.commission_type, rate: num(form.commission_rate) }
          : null,
        existingRuleId: rule.data?.id ?? null,
      }),
    meta: { silent: true },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      queryClient.invalidateQueries({ queryKey: commissionKeys.all });
      toast.success(t('Pay saved for {{name}}', { name: staff.display_name }));
      onClose();
    },
  });

  const baseCode = base?.code ?? 'USD';
  const money = {
    input: { endAdornment: <InputAdornment position="end">{baseCode}</InputAdornment> },
  };

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (form && errors.length === 0) save.mutate();
        }}
      >
        <DialogTitle>{t('Pay & commission · {{name}}', { name: staff.display_name })}</DialogTitle>
        <DialogContent>
          {!form ? (
            <Box sx={{ py: 6, textAlign: 'center' }}>
              {pay.error || rule.error ? (
                <Alert severity="error">{getErrorMessage(pay.error ?? rule.error)}</Alert>
              ) : (
                <CircularProgress />
              )}
            </Box>
          ) : (
            <Stack spacing={2.5} sx={{ pt: 1 }}>
              {save.error && <Alert severity="error">{getErrorMessage(save.error)}</Alert>}

              <TextField
                select
                label={t('Pay')}
                value={form.pay_type}
                onChange={(e) => set('pay_type', e.target.value)}
              >
                {Object.entries(PAY_TYPES).map(([key, label]) => (
                  <MenuItem key={key} value={key}>
                    {t(label)}
                  </MenuItem>
                ))}
              </TextField>

              {form.pay_type === 'salary' && (
                <TextField
                  required
                  type="number"
                  label={t('Salary per month')}
                  value={form.salary}
                  onChange={(e) => set('salary', e.target.value)}
                  helperText={t('A run shorter than a month pays its share of the month.')}
                  slotProps={{ ...money, htmlInput: { min: 0, step: 'any' } }}
                />
              )}
              {form.pay_type === 'hourly' && (
                <TextField
                  required
                  type="number"
                  label={t('Per hour')}
                  value={form.hourly_rate}
                  onChange={(e) => set('hourly_rate', e.target.value)}
                  helperText={t('Hours come from the time clock.')}
                  slotProps={{ ...money, htmlInput: { min: 0, step: 'any' } }}
                />
              )}
              {form.pay_type !== 'none' && (
                <TextField
                  type="number"
                  label={t('Per overtime hour')}
                  value={form.overtime_rate}
                  onChange={(e) => set('overtime_rate', e.target.value)}
                  helperText={
                    form.pay_type === 'hourly'
                      ? t('Blank: the hourly rate × the overtime multiplier (Settings › Business).')
                      : t('Blank: overtime isn’t paid on top of the salary.')
                  }
                  slotProps={{ ...money, htmlInput: { min: 0, step: 'any' } }}
                />
              )}

              <Box>
                <Typography variant="subtitle2">{t('Paid in')}</Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {t(
                    'Pay is worked out in {{currency}}; the net can be paid in parts in other currencies at the rate on the day the run is approved.',
                    { currency: baseCode }
                  )}
                </Typography>
                <Stack spacing={1.5} sx={{ mt: 1.5 }}>
                  {form.split.length === 0 && (
                    <Typography variant="body2">
                      {t('All in {{currency}}', { currency: baseCode })}
                    </Typography>
                  )}
                  {form.split.map((part, i) => (
                    <Stack key={i} direction="row" spacing={1} alignItems="center">
                      <TextField
                        select
                        size="small"
                        label={t('Currency')}
                        value={part.currency}
                        onChange={(e) =>
                          set(
                            'split',
                            form.split.map((p, j) =>
                              j === i ? { ...p, currency: e.target.value } : p
                            )
                          )
                        }
                        sx={{ width: 140 }}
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
                        label={t('Share')}
                        value={part.percent}
                        onChange={(e) =>
                          set(
                            'split',
                            form.split.map((p, j) =>
                              j === i ? { ...p, percent: e.target.value } : p
                            )
                          )
                        }
                        slotProps={{
                          input: {
                            endAdornment: <InputAdornment position="end">%</InputAdornment>,
                          },
                          htmlInput: { min: 0, max: 100, step: 'any' },
                        }}
                        sx={{ width: 130 }}
                      />
                      <IconButton
                        aria-label={t('Remove')}
                        onClick={() =>
                          set(
                            'split',
                            form.split.filter((_, j) => j !== i)
                          )
                        }
                      >
                        <Iconify icon="solar:trash-bin-trash-bold" />
                      </IconButton>
                    </Stack>
                  ))}
                  <Button
                    size="small"
                    color="inherit"
                    startIcon={<Iconify icon="mingcute:add-line" />}
                    sx={{ alignSelf: 'flex-start' }}
                    onClick={() =>
                      set(
                        'split',
                        form.split.length === 0
                          ? [
                              { currency: baseCode, percent: '50' },
                              {
                                currency: currencies.find((c) => !c.isBase)?.code ?? baseCode,
                                percent: '50',
                              },
                            ]
                          : [...form.split, { currency: '', percent: '' }]
                      )
                    }
                  >
                    {form.split.length === 0 ? t('Split across currencies') : t('Add a currency')}
                  </Button>
                </Stack>
              </Box>

              <Divider sx={{ borderStyle: 'dashed' }} />

              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1.5 }}>
                  {t('Default commission')}
                </Typography>
                <Stack direction="row" spacing={1}>
                  <TextField
                    select
                    label={t('Commission')}
                    value={form.commission_type}
                    onChange={(e) => set('commission_type', e.target.value)}
                    sx={{ width: 200 }}
                    slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
                  >
                    <MenuItem value="">{t('None of their own')}</MenuItem>
                    <MenuItem value="percent">{t('% of price')}</MenuItem>
                    <MenuItem value="fixed">{t('Per item')}</MenuItem>
                  </TextField>
                  {form.commission_type && (
                    <TextField
                      required
                      type="number"
                      label={form.commission_type === 'percent' ? t('Percent') : t('Per item')}
                      value={form.commission_rate}
                      onChange={(e) => set('commission_rate', e.target.value)}
                      sx={{ flex: 1 }}
                      slotProps={{
                        input: {
                          endAdornment: (
                            <InputAdornment position="end">
                              {form.commission_type === 'percent' ? '%' : baseCode}
                            </InputAdornment>
                          ),
                        },
                        htmlInput: { min: 0, step: 'any' },
                      }}
                    />
                  )}
                </Stack>
                <Typography
                  variant="caption"
                  sx={{ color: 'text.secondary', mt: 0.5, display: 'block' }}
                >
                  {t(
                    'Used for what they sell when no product or category rule applies (Staff › Commissions › Rules).'
                  )}
                </Typography>
              </Box>

              <TextField
                label={t('Note')}
                value={form.note}
                onChange={(e) => set('note', e.target.value)}
                slotProps={{ htmlInput: { maxLength: 300 } }}
              />

              {errors.length > 0 && <Alert severity="warning">{errors[0]}</Alert>}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button
            type="submit"
            variant="contained"
            loading={save.isPending}
            disabled={!form || errors.length > 0}
          >
            {t('Save')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
