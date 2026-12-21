import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import ToggleButton from '@mui/material/ToggleButton';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';

import { useCurrencies } from 'src/hooks';
import { payrollKeys, getErrorMessage, ADJUSTMENT_KINDS, savePayAdjustment } from 'src/api';

import { toast } from 'src/components/snackbar';

import { toDateString } from './payroll-utils';
import { staffOptionLabel } from './payroll-shared';

// ----------------------------------------------------------------------

const HELP = {
  bonus: 'Added to the next pay.',
  deduction: 'Taken off the next pay.',
  advance: 'Money already handed over: taken off the next pay.',
};

/**
 * A bonus, deduction or advance. adjustment: a pay_adjustment_list row (or a line's
 * adjustment), or null. staffId fixes the person (from a payroll line).
 */
export function PayAdjustmentDialog({ adjustment, staff = [], staffId, defaultDate, onClose }) {
  const queryClient = useQueryClient();
  const { currencies, base, format } = useCurrencies();
  const isNew = !adjustment?.id;

  const [person, setPerson] = useState(adjustment?.staff_id ?? staffId ?? '');
  const [kind, setKind] = useState(adjustment?.kind ?? 'bonus');
  const [date, setDate] = useState(
    adjustment?.effective_on ?? defaultDate ?? toDateString(new Date())
  );
  const [currency, setCurrency] = useState(adjustment?.currency ?? base?.code ?? '');
  const [amount, setAmount] = useState(adjustment ? String(Number(adjustment.amount)) : '');
  const [note, setNote] = useState(adjustment?.note ?? '');

  const code = currency || base?.code;
  const rate = currencies.find((c) => c.code === code)?.rate;
  const value = Number(amount);
  const ready = (person || !isNew) && date && value > 0;

  const save = useMutation({
    mutationFn: () =>
      savePayAdjustment({
        id: adjustment?.id,
        staff_id: person,
        kind,
        effective_on: date,
        currency: code,
        amount: value,
        note: note.trim() || null,
      }),
    meta: { silent: true },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toast.success(`${ADJUSTMENT_KINDS[kind].label} saved`);
      onClose();
    },
  });

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) save.mutate();
        }}
      >
        <DialogTitle>{isNew ? 'Bonus, deduction or advance' : 'Edit'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {save.error && <Alert severity="error">{getErrorMessage(save.error)}</Alert>}

            {isNew && !staffId && (
              <TextField
                select
                required
                label="Who"
                value={person}
                onChange={(e) => setPerson(e.target.value)}
              >
                {staff.map((s) => (
                  <MenuItem key={s.id} value={s.id}>
                    {staffOptionLabel(s)}
                  </MenuItem>
                ))}
              </TextField>
            )}

            <Box>
              <ToggleButtonGroup
                exclusive
                fullWidth
                size="small"
                value={kind}
                onChange={(_e, v) => v && setKind(v)}
              >
                {Object.entries(ADJUSTMENT_KINDS).map(([key, k]) => (
                  <ToggleButton key={key} value={key}>
                    {k.label}
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
              <Typography
                variant="caption"
                sx={{ color: 'text.secondary', mt: 0.5, display: 'block' }}
              >
                {HELP[kind]}
              </Typography>
            </Box>

            <TextField
              required
              type="date"
              label="Date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              helperText="Paid by the first payroll run whose period ends on or after this date"
              slotProps={{ inputLabel: { shrink: true } }}
            />

            <Stack direction="row" spacing={2}>
              <TextField
                select
                label="Currency"
                value={code ?? ''}
                onChange={(e) => setCurrency(e.target.value)}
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
                label="Amount"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                sx={{ flex: 1 }}
                slotProps={{ htmlInput: { min: 0, step: 'any' } }}
              />
            </Stack>
            {code && base && code !== base.code && value > 0 && rate && (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                ≈ {format(value / rate, base.code)} at today’s rate (kept when saved)
              </Typography>
            )}

            <TextField
              label="Note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              helperText="Shown on the payslip"
              slotProps={{ htmlInput: { maxLength: 200 } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" loading={save.isPending} disabled={!ready}>
            Save
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
