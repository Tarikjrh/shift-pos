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

import { useTranslate } from 'src/locales';
import { fixedT } from 'src/locales/t-key';
import { payrollKeys, getErrorMessage, fetchStaffOptions } from 'src/api';

import { CustomBreadcrumbs } from 'src/components/custom-breadcrumbs';

import { StaffTabs } from 'src/sections/staff/staff-tabs';

import { usePermissions } from 'src/auth/hooks';

import { periodDates, TIME_PERIODS } from './payroll-utils';

// ----------------------------------------------------------------------

/** "Staff" heading + tabs, shared by the time, commission and payroll screens. */
export function StaffHeader({ title, links = [], action }) {
  const { t } = useTranslate('staff');
  return (
    <>
      <CustomBreadcrumbs
        heading={title ?? t('Staff')}
        links={[
          { name: t('Dashboard'), href: paths.dashboard.root },
          { name: t('Staff'), href: paths.dashboard.staff },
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

export function staffOptionLabel(s) {
  const t = fixedT('staff');
  return s.status === 'active'
    ? s.display_name
    : t('{{name}} (inactive)', { name: s.display_name });
}

/** A <ListFilters> period select; blank = `fallback`. */
export function periodFilterDef(fallback = 'this_week') {
  const t = fixedT('staff');
  return {
    key: 'period',
    label: t('Period'),
    allLabel: t(TIME_PERIODS[fallback]),
    showAllLabel: true,
    minWidth: 150,
    options: Object.entries(TIME_PERIODS)
      .filter(([value]) => value !== fallback)
      .map(([value, label]) => ({ value, label: t(label) })),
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
  const { t } = useTranslate('staff');
  if (table.filters.period !== 'custom') return null;
  return (
    <>
      <TextField
        type="date"
        label={t('From')}
        value={table.filters.from ?? ''}
        onChange={(e) => table.setFilter('from', e.target.value)}
        slotProps={{ inputLabel: { shrink: true } }}
        sx={{ width: 170 }}
      />
      <TextField
        type="date"
        label={t('To')}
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
  confirmLabel,
  color = 'error',
  label,
  pending,
  error,
  onConfirm,
  onClose,
}) {
  const { t } = useTranslate('staff');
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
              label={label ?? t('Reason')}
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
            color={color}
            loading={pending}
            disabled={!reason.trim()}
          >
            {confirmLabel ?? t('Confirm')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
