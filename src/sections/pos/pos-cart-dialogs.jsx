import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import List from '@mui/material/List';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import ToggleButton from '@mui/material/ToggleButton';
import ListItemText from '@mui/material/ListItemText';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import ListItemButton from '@mui/material/ListItemButton';
import InputAdornment from '@mui/material/InputAdornment';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';

import { fDate } from 'src/utils/format-time';
import { formatPhone } from 'src/utils/phone';

import { useCurrencies } from 'src/hooks';
import { getTillDevice } from 'src/tenant';
import { clientKeys, registerKeys, searchClients, fetchTillInfo } from 'src/api';

import { Iconify } from 'src/components/iconify';

import { ClientFormDialog } from 'src/sections/client/client-form-dialog';

// ----------------------------------------------------------------------

/** Discount as a percent or an amount in the base currency. */
function DiscountInput({ type, value, onTypeChange, onValueChange, symbol, autoFocus }) {
  return (
    <Box sx={{ gap: 1, display: 'flex' }}>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={type}
        onChange={(_e, v) => v && onTypeChange(v)}
      >
        <ToggleButton value="percent" sx={{ px: 2 }}>
          %
        </ToggleButton>
        <ToggleButton value="amount" sx={{ px: 2 }}>
          {symbol}
        </ToggleButton>
      </ToggleButtonGroup>
      <TextField
        fullWidth
        size="small"
        type="number"
        label="Discount"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        slotProps={{
          htmlInput: { min: 0, max: type === 'percent' ? 100 : undefined, step: 'any' },
        }}
      />
    </Box>
  );
}

/** Staff who can work at this till (to credit a line to a seller). */
export function useTillStaff() {
  const token = getTillDevice()?.token;
  const info = useQuery({
    queryKey: registerKeys.till(token),
    queryFn: () => fetchTillInfo(token),
    enabled: !!token,
    staleTime: 5 * 60_000,
  });
  return info.data?.staff ?? [];
}

export function LineDialog({ line, onChange, onRemove, onClose, maxDiscountPercent }) {
  const { base, format } = useCurrencies();
  const staff = useTillStaff();
  const [draft, setDraft] = useState({
    quantity: String(line.quantity),
    unitPrice: line.unitPrice === null ? '' : String(line.unitPrice),
    discountType: line.discountType ?? 'percent',
    discountValue: line.discountValue ? String(line.discountValue) : '',
    staffId: line.staffId ?? '',
    note: line.note ?? '',
  });
  const set = (changes) => setDraft((d) => ({ ...d, ...changes }));

  const save = () => {
    onChange({
      quantity: Number(draft.quantity) > 0 ? Number(draft.quantity) : line.quantity,
      unitPrice: draft.unitPrice === '' ? null : Number(draft.unitPrice),
      discountType: draft.discountType,
      discountValue: Number(draft.discountValue) || 0,
      staffId: draft.staffId || null,
      note: draft.note.trim(),
    });
    onClose();
  };

  const percent =
    draft.discountType === 'percent'
      ? Number(draft.discountValue) || 0
      : ((Number(draft.discountValue) || 0) * 100) /
        ((Number(draft.quantity) || 0) *
          (draft.unitPrice === '' ? line.listPrice : Number(draft.unitPrice)) || 1);

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <DialogTitle>
        {line.name}
        {line.title && (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {line.title}
          </Typography>
        )}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          <Box sx={{ gap: 2, display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
            <TextField
              label="Quantity"
              type="number"
              value={draft.quantity}
              onChange={(e) => set({ quantity: e.target.value })}
              slotProps={{ htmlInput: { min: 0, step: 'any', inputMode: 'decimal' } }}
            />
            <TextField
              label="Price"
              type="number"
              value={draft.unitPrice}
              placeholder={String(line.listPrice)}
              onChange={(e) => set({ unitPrice: e.target.value })}
              helperText={
                draft.unitPrice !== '' ? `List price ${format(line.listPrice, base?.code)}` : ' '
              }
              slotProps={{
                htmlInput: { min: 0, step: 'any', inputMode: 'decimal' },
                inputLabel: { shrink: true },
                input: {
                  startAdornment: <InputAdornment position="start">{base?.symbol}</InputAdornment>,
                },
              }}
            />
          </Box>
          <DiscountInput
            type={draft.discountType}
            value={draft.discountValue}
            symbol={base?.symbol ?? '$'}
            onTypeChange={(v) => set({ discountType: v })}
            onValueChange={(v) => set({ discountValue: v })}
          />
          {percent > maxDiscountPercent && (
            <Alert severity="info">
              Above your {maxDiscountPercent}% limit: a manager approves when you pay.
            </Alert>
          )}
          {staff.length > 0 && (
            <TextField
              select
              label="Sold by"
              value={draft.staffId}
              onChange={(e) => set({ staffId: e.target.value })}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
            >
              <MenuItem value="">Me (the cashier)</MenuItem>
              {staff.map((s) => (
                <MenuItem key={s.id} value={s.id}>
                  {s.name}
                </MenuItem>
              ))}
            </TextField>
          )}
          <TextField
            label="Note"
            value={draft.note}
            onChange={(e) => set({ note: e.target.value })}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button
          color="error"
          startIcon={<Iconify icon="solar:trash-bin-trash-bold" />}
          onClick={() => {
            onRemove();
            onClose();
          }}
          sx={{ mr: 'auto' }}
        >
          Remove
        </Button>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={save}>
          Done
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ----------------------------------------------------------------------

export function CartDiscountDialog({ cart, onSave, onClose, requireReason, maxDiscountPercent }) {
  const { base } = useCurrencies();
  const [type, setType] = useState(cart.cartDiscount?.type ?? 'percent');
  const [value, setValue] = useState(
    cart.cartDiscount?.value ? String(cart.cartDiscount.value) : ''
  );
  const [reason, setReason] = useState(cart.discountReason ?? '');

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <DialogTitle>Discount on the whole sale</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          <DiscountInput
            autoFocus
            type={type}
            value={value}
            symbol={base?.symbol ?? '$'}
            onTypeChange={setType}
            onValueChange={setValue}
          />
          {type === 'percent' && Number(value) > maxDiscountPercent && (
            <Alert severity="info">
              Above your {maxDiscountPercent}% limit: a manager approves when you pay.
            </Alert>
          )}
          <TextField
            label={requireReason ? 'Reason (required)' : 'Reason'}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        {cart.cartDiscount?.value > 0 && (
          <Button
            color="error"
            sx={{ mr: 'auto' }}
            onClick={() => {
              onSave({ cartDiscount: null });
              onClose();
            }}
          >
            Remove
          </Button>
        )}
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          onClick={() => {
            onSave({
              cartDiscount: Number(value) > 0 ? { type, value: Number(value) } : null,
              discountReason: reason.trim(),
            });
            onClose();
          }}
        >
          Apply
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ----------------------------------------------------------------------

/** Find a client by phone or name, or create one on the spot. */
export function ClientPickerDialog({ onPick, onClose }) {
  const { format, base } = useCurrencies();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const results = useQuery({
    queryKey: clientKeys.search(q),
    queryFn: () => searchClients(q, 8),
    enabled: q.length >= 2,
  });

  const looksLikePhone = /^[0-9+()./ -]+$/.test(search.trim());

  if (creating) {
    return (
      <ClientFormDialog
        quick
        client={null}
        initialValues={looksLikePhone ? { phone: search.trim() } : { first_name: search.trim() }}
        onClose={() => setCreating(false)}
        onSaved={(saved) => {
          onPick(saved);
          onClose();
        }}
        onUseExisting={(existing) => {
          onPick(existing);
          onClose();
        }}
      />
    );
  }

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <DialogTitle>Client</DialogTitle>
      <DialogContent sx={{ pb: 1 }}>
        <TextField
          fullWidth
          autoFocus
          placeholder="Phone or name"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          slotProps={{
            htmlInput: { inputMode: 'search' },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <Iconify icon="eva:search-fill" sx={{ color: 'text.disabled' }} />
                </InputAdornment>
              ),
              endAdornment: search && (
                <IconButton size="small" onClick={() => setSearch('')} aria-label="Clear">
                  <Iconify icon="mingcute:close-line" width={18} />
                </IconButton>
              ),
            },
          }}
        />
        <List sx={{ minHeight: 120 }}>
          {(results.data ?? []).map((c) => (
            <ListItemButton
              key={c.id}
              onClick={() => {
                onPick(c);
                onClose();
              }}
            >
              <ListItemText
                primary={c.full_name}
                secondary={[
                  formatPhone(c.phone),
                  c.visit_count
                    ? `${c.visit_count} visits · ${format(c.total_spent, base?.code)}`
                    : 'New',
                  c.last_visit_at ? `last ${fDate(c.last_visit_at)}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
            </ListItemButton>
          ))}
          {q.length >= 2 && results.data && !results.data.length && (
            <Typography variant="body2" sx={{ color: 'text.secondary', p: 2 }}>
              No client matches “{q}”.
            </Typography>
          )}
        </List>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ mr: 'auto' }}>
          Cancel
        </Button>
        <Button
          variant="contained"
          startIcon={<Iconify icon="solar:user-plus-bold" />}
          onClick={() => setCreating(true)}
        >
          New client
        </Button>
      </DialogActions>
    </Dialog>
  );
}
