import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import TextField from '@mui/material/TextField';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { paths } from 'src/routes/paths';

import { payrollKeys, getErrorMessage, fetchStaffOptions } from 'src/api';

import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { StaffTabs } from 'src/sections/staff/staff-tabs';

import { usePermissions } from 'src/auth/hooks';

import { periodDates, TIME_PERIODS } from './payroll-utils';

// ----------------------------------------------------------------------

/** "Staff" heading + tabs, shared by the time, commission and payroll screens. */
export function StaffHeader({ title, links = [], action }) {
  return (
    <>
      <CustomBreadcrumbs
        heading={title ?? 'Staff'}
        links={[
          { name: 'Dashboard', href: paths.dashboard.root },
          { name: 'Staff', href: paths.dashboard.staff },
          ...links,
        ]}
        action={action}
        sx={{ mb: 3 }}
      />
      <StaffTabs sx={{ mb: 3 }} />
    </>
  );
}

/** Staff to pick or filter by (needs staff.view; without it the list is just yourself). */
export function useStaffOptions(enabled = true) {
  const { can } = usePermissions();
  return useQuery({
    queryKey: payrollKeys.staffOptions,
    queryFn: fetchStaffOptions,
    enabled: enabled && can('staff.view'),
    staleTime: 5 * 60_000,
  });
}

export const staffOptionLabel = (s) =>
  s.status === 'active' ? s.display_name : `${s.display_name} (inactive)`;

/** A <ListFilters> period select; blank = `fallback`. */
export function periodFilterDef(fallback = 'this_week') {
  return {
    key: 'period',
    label: 'Period',
    allLabel: TIME_PERIODS[fallback],
    showAllLabel: true,
    minWidth: 150,
    options: Object.entries(TIME_PERIODS)
      .filter(([value]) => value !== fallback)
      .map(([value, label]) => ({ value, label })),
  };
}

/** The dates a table's period filter stands for ({ from, to } or null). */
export function tablePeriod(table, fallback = 'this_week') {
  return periodDates(table.filters.period || fallback, new Date(), {
    from: table.filters.from,
    to: table.filters.to,
  });
}

/** From / to date fields, shown when the period is "Pick dates". */
export function CustomPeriodFields({ table }) {
  if (table.filters.period !== 'custom') return null;
  return (
    <>
      <TextField
        type="date"
        label="From"
        value={table.filters.from ?? ''}
        onChange={(e) => table.setFilter('from', e.target.value)}
        slotProps={{ inputLabel: { shrink: true } }}
        sx={{ width: 170 }}
      />
      <TextField
        type="date"
        label="To"
        value={table.filters.to ?? ''}
        onChange={(e) => table.setFilter('to', e.target.value)}
        slotProps={{ inputLabel: { shrink: true } }}
        sx={{ width: 170 }}
      />
    </>
  );
}

/** Asks why (required), then runs onConfirm(reason). */
export function ReasonDialog({
  title,
  description,
  confirmLabel = 'Confirm',
  color = 'error',
  label = 'Reason',
  pending,
  error,
  onConfirm,
  onClose,
}) {
  const [reason, setReason] = useState('');
  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (reason.trim()) onConfirm(reason.trim());
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {description}
            {error && <Alert severity="error">{getErrorMessage(error)}</Alert>}
            <TextField
              autoFocus
              required
              label={label}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 200 } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            type="submit"
            variant="contained"
            color={color}
            loading={pending}
            disabled={!reason.trim()}
          >
            {confirmLabel}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
