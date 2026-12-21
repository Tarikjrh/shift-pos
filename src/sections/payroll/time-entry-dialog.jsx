import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { useTranslate } from 'src/locales';
import { formatMinutes } from 'src/payroll';
import { timeKeys, payrollKeys, saveTimeEntry, getErrorMessage } from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import { staffOptionLabel } from './payroll-shared';
import { shiftErrors, toLocalInput, shiftMinutes, fromLocalInput } from './payroll-utils';

// ----------------------------------------------------------------------

/**
 * Add a shift or correct one (managers, time.manage). Always with a reason.
 * entry: a time_entry_list row, or null for a new shift.
 */
export function TimeEntryDialog({ entry, staff = [], locations = [], defaultLocationId, onClose }) {
  const { t } = useTranslate('staff');
  const queryClient = useQueryClient();
  const isNew = !entry;

  const [staffId, setStaffId] = useState(entry?.staff_id ?? '');
  const [locationId, setLocationId] = useState(entry?.location_id ?? defaultLocationId ?? '');
  const [clockIn, setClockIn] = useState(toLocalInput(entry?.clock_in));
  const [clockOut, setClockOut] = useState(toLocalInput(entry?.clock_out));
  const [breaks, setBreaks] = useState(
    (entry?.breaks ?? []).map((b) => ({ start: toLocalInput(b.start), end: toLocalInput(b.end) }))
  );
  const [note, setNote] = useState(entry?.note ?? '');
  const [reason, setReason] = useState('');

  const shift = { clockIn, clockOut, breaks };
  const errors = shiftErrors(shift);
  const ready = errors.length === 0 && (!isNew || (staffId && locationId)) && reason.trim();

  const save = useMutation({
    mutationFn: () =>
      saveTimeEntry(
        {
          id: entry?.id,
          staff_id: isNew ? staffId : undefined,
          location_id: locationId || undefined,
          clock_in: fromLocalInput(clockIn),
          clock_out: fromLocalInput(clockOut),
          breaks: breaks.map((b) => ({
            start: fromLocalInput(b.start),
            end: fromLocalInput(b.end),
          })),
          note: note.trim() || null,
        },
        reason.trim()
      ),
    meta: { silent: true },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: timeKeys.all });
      queryClient.invalidateQueries({ queryKey: payrollKeys.all });
      toast.success(isNew ? t('Shift added') : t('Shift corrected'));
      onClose();
    },
  });

  const setBreak = (i, key, value) =>
    setBreaks((list) => list.map((b, j) => (j === i ? { ...b, [key]: value } : b)));

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) save.mutate();
        }}
      >
        <DialogTitle>
          {isNew ? t('Add a shift') : t('Correct {{name}}’s shift', { name: entry.staff_name })}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {save.error && <Alert severity="error">{getErrorMessage(save.error)}</Alert>}

            {isNew && (
              <TextField
                select
                required
                label={t('Who')}
                value={staffId}
                onChange={(e) => setStaffId(e.target.value)}
              >
                {staff.map((s) => (
                  <MenuItem key={s.id} value={s.id}>
                    {staffOptionLabel(s)}
                  </MenuItem>
                ))}
              </TextField>
            )}

            <TextField
              select
              required
              label={t('Where')}
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
            >
              {locations.map((l) => (
                <MenuItem key={l.id} value={l.id}>
                  {l.name}
                </MenuItem>
              ))}
            </TextField>

            <Box sx={{ gap: 2, display: 'grid', gridTemplateColumns: { sm: '1fr 1fr' } }}>
              <TextField
                required
                type="datetime-local"
                label={t('Clock in')}
                value={clockIn}
                onChange={(e) => setClockIn(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                type="datetime-local"
                label={t('Clock out')}
                value={clockOut}
                onChange={(e) => setClockOut(e.target.value)}
                helperText={clockOut ? ' ' : t('Blank: still clocked in')}
                slotProps={{ inputLabel: { shrink: true } }}
              />
            </Box>

            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                {t('Breaks')}
              </Typography>
              <Stack spacing={1.5}>
                {breaks.map((b, i) => (
                  <Box key={i} sx={{ gap: 1, display: 'flex', alignItems: 'center' }}>
                    <TextField
                      size="small"
                      type="datetime-local"
                      label={t('From')}
                      value={b.start}
                      onChange={(e) => setBreak(i, 'start', e.target.value)}
                      slotProps={{ inputLabel: { shrink: true } }}
                      sx={{ flex: 1 }}
                    />
                    <TextField
                      size="small"
                      type="datetime-local"
                      label={t('To')}
                      value={b.end}
                      onChange={(e) => setBreak(i, 'end', e.target.value)}
                      slotProps={{ inputLabel: { shrink: true } }}
                      sx={{ flex: 1 }}
                    />
                    <IconButton
                      aria-label={t('Remove break')}
                      onClick={() => setBreaks((list) => list.filter((_, j) => j !== i))}
                    >
                      <Iconify icon="solar:trash-bin-trash-bold" />
                    </IconButton>
                  </Box>
                ))}
                <Button
                  size="small"
                  color="inherit"
                  startIcon={<Iconify icon="mingcute:add-line" />}
                  onClick={() =>
                    setBreaks((list) => [...list, { start: clockIn || '', end: clockIn || '' }])
                  }
                  sx={{ alignSelf: 'flex-start' }}
                >
                  {t('Add a break')}
                </Button>
              </Stack>
            </Box>

            {clockIn && errors.length === 0 && (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {clockOut
                  ? t('Worked: {{time}}', { time: formatMinutes(shiftMinutes(shift)) })
                  : t('Worked: {{time}} so far', { time: formatMinutes(shiftMinutes(shift)) })}
              </Typography>
            )}
            {clockIn && errors.length > 0 && <Alert severity="warning">{errors[0]}</Alert>}

            <TextField
              label={t('Note')}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 300 } }}
            />
            <TextField
              required
              label={isNew ? t('Why is it added by hand?') : t('Why is it corrected?')}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              helperText={t('Kept with the shift and in its history')}
              slotProps={{ htmlInput: { maxLength: 200 } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button type="submit" variant="contained" loading={save.isPending} disabled={!ready}>
            {t('Save')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
