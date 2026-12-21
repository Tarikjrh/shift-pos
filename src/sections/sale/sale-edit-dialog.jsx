import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { useCurrencies } from 'src/hooks';
import { useTranslate } from 'src/locales';
import { saleKeys, editSale, getErrorMessage, fetchSaleStaffOptions } from 'src/api';

import { formatQty } from 'src/sections/inventory/stock-utils';
import { ClientPickerDialog } from 'src/sections/pos/pos-cart-dialogs';
import { ApprovalCancelled } from 'src/sections/till/manager-approval';

import { usePermissions } from 'src/auth/hooks';

import { saleChanges, METHOD_LABELS } from './sale-utils';

// ----------------------------------------------------------------------

/**
 * Correct a completed sale: client, note, who sold each line, a payment's method
 * (only while its till session is open). Every save is a revision with a reason.
 */
export function SaleEditDialog({ detail, approval, onClose, onDone }) {
  const { t } = useTranslate('sales');
  const { sale, items, payments, rules } = detail;
  const { format } = useCurrencies();
  const { can } = usePermissions();

  const [client, setClient] = useState(detail.client);
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState(sale.note ?? '');
  const [sellers, setSellers] = useState(() =>
    Object.fromEntries(items.map((i) => [i.id, i.staff_id ?? '']))
  );
  const [methods, setMethods] = useState(() =>
    Object.fromEntries(
      payments.map((p) => [p.id, { method: p.method, reference: p.reference ?? '' }])
    )
  );
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);

  const staff = useQuery({
    queryKey: saleKeys.staff(sale.location_id),
    queryFn: () => fetchSaleStaffOptions(sale.location_id),
  });

  const hasRefunds = detail.refunds.length > 0;
  const changes = saleChanges(detail, {
    clientId: client?.id ?? null,
    note,
    sellers,
    payments: rules.payments_editable ? methods : {},
  });
  const changed = Object.keys(changes).length > 0;

  const submit = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const permission = rules.edit_permission;
      const { approvalId } = await approval.ensure(
        permission,
        t('Change {{number}}.', { number: sale.number })
      );
      return editSale({
        saleId: sale.id,
        changes,
        reason: reason.trim(),
        approvals: approvalId ? { [permission]: approvalId } : {},
      });
    },
    onSuccess: onDone,
    onError: (e) => {
      if (!(e instanceof ApprovalCancelled)) setError(getErrorMessage(e));
    },
  });

  // staff who no longer work here still show on lines they sold
  const staffOptions = [
    ...(staff.data ?? []),
    ...items
      .filter((i) => i.staff_id && !(staff.data ?? []).some((s) => s.id === i.staff_id))
      .map((i) => ({
        id: i.staff_id,
        display_name: i.staff_name ?? t('Someone'),
        status: 'other',
      })),
  ].filter((s, index, list) => list.findIndex((x) => x.id === s.id) === index);

  if (picking) {
    return (
      <ClientPickerDialog
        onClose={() => setPicking(false)}
        onPick={(picked) => setClient({ id: picked.id, name: picked.full_name })}
      />
    );
  }

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={submit.isPending ? undefined : onClose}>
      <DialogTitle>{t('Edit {{number}}', { number: sale.number })}</DialogTitle>
      <DialogContent>
        <Stack spacing={3} sx={{ pt: 1 }}>
          {rules.edit_permission === 'sales.edit_after_close' && (
            <Alert severity="info">
              {t(
                'This sale’s till session is closed: changes are kept as a revision, and its payments stay as they are.'
              )}
            </Alert>
          )}

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              {t('Client')}
            </Typography>
            <Box sx={{ gap: 1, display: 'flex', alignItems: 'center', flexWrap: 'wrap' }}>
              <Typography sx={{ flex: 1 }}>
                {client ? client.name : <span style={{ opacity: 0.6 }}>{t('Walk-in')}</span>}
              </Typography>
              <Button
                size="small"
                variant="outlined"
                disabled={hasRefunds || !can('clients.view')}
                onClick={() => setPicking(true)}
              >
                {client ? t('Change client') : t('Add client')}
              </Button>
              {client && (
                <Button
                  size="small"
                  color="inherit"
                  disabled={hasRefunds}
                  onClick={() => setClient(null)}
                >
                  {t('Walk-in')}
                </Button>
              )}
            </Box>
            {hasRefunds && (
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {t('This sale has refunds, so its client can’t change.')}
              </Typography>
            )}
          </Box>

          <TextField
            label={t('Note')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            multiline
            minRows={2}
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              {t('Who sold each item')}
            </Typography>
            <Stack spacing={1.5}>
              {items.map((item) => (
                <Box key={item.id} sx={{ gap: 1.5, display: 'flex', alignItems: 'center' }}>
                  <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap>
                    {formatQty(item.quantity)} ×{' '}
                    {item.variant_title ? `${item.name} · ${item.variant_title}` : item.name}
                  </Typography>
                  <TextField
                    select
                    size="small"
                    value={sellers[item.id] ?? ''}
                    onChange={(e) => setSellers((s) => ({ ...s, [item.id]: e.target.value }))}
                    sx={{ width: 200 }}
                    slotProps={{
                      htmlInput: { 'aria-label': t('Seller of {{name}}', { name: item.name }) },
                    }}
                  >
                    {staffOptions.map((s) => (
                      <MenuItem key={s.id} value={s.id}>
                        {s.status === 'inactive'
                          ? t('{{name}} (inactive)', { name: s.display_name })
                          : s.display_name}
                      </MenuItem>
                    ))}
                  </TextField>
                </Box>
              ))}
            </Stack>
          </Box>

          {rules.payments_editable && payments.length > 0 && (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                {t('Payments')}
              </Typography>
              <Typography
                variant="caption"
                sx={{ display: 'block', mb: 1, color: 'text.secondary' }}
              >
                {t(
                  'Fix a payment rung up with the wrong method (amounts can’t change: refund instead). The till’s expected cash follows.'
                )}
              </Typography>
              <Stack spacing={1.5}>
                {payments.map((p) => (
                  <Box key={p.id} sx={{ gap: 1.5, display: 'flex', alignItems: 'center' }}>
                    <Typography variant="body2" sx={{ width: 140 }}>
                      {format(p.amount, p.currency)}
                    </Typography>
                    <TextField
                      select
                      size="small"
                      value={methods[p.id]?.method ?? p.method}
                      onChange={(e) =>
                        setMethods((m) => ({
                          ...m,
                          [p.id]: { ...m[p.id], method: e.target.value },
                        }))
                      }
                      sx={{ width: 130 }}
                      slotProps={{ htmlInput: { 'aria-label': t('Payment method') } }}
                    >
                      {Object.entries(METHOD_LABELS).map(([value, label]) => (
                        <MenuItem key={value} value={value}>
                          {t(label)}
                        </MenuItem>
                      ))}
                    </TextField>
                    <TextField
                      size="small"
                      placeholder={t('Reference')}
                      value={methods[p.id]?.reference ?? ''}
                      onChange={(e) =>
                        setMethods((m) => ({
                          ...m,
                          [p.id]: { ...m[p.id], reference: e.target.value },
                        }))
                      }
                      sx={{ flex: 1 }}
                    />
                  </Box>
                ))}
              </Stack>
            </Box>
          )}

          <Divider sx={{ borderStyle: 'dashed' }} />

          <TextField
            required
            label={t('Reason for the change')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 200 } }}
          />
          <Typography variant="caption" sx={{ color: 'text.secondary', mt: -2 }}>
            {t(
              'Items, quantities and prices can’t be edited: refund them (and ring up a new sale).'
            )}
          </Typography>

          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose} disabled={submit.isPending}>
          {t('Cancel')}
        </Button>
        <Button
          variant="contained"
          disabled={!changed || !reason.trim()}
          loading={submit.isPending}
          onClick={() => {
            setError(null);
            submit.mutate();
          }}
        >
          {t('Save changes')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
