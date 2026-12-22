import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Switch from '@mui/material/Switch';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import Autocomplete from '@mui/material/Autocomplete';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import FormControlLabel from '@mui/material/FormControlLabel';

import { useCurrencies } from 'src/hooks';
import { useTranslate } from 'src/locales';
import { expenseKeys, saveExpense, getErrorMessage } from 'src/api';

import { toast } from 'src/components/snackbar';

import { toBase, toDateString, EXPENSE_METHODS } from './expense-utils';
import { useSupplierOptions, useExpenseLocations, useExpenseCategories } from './expense-shared';

// ----------------------------------------------------------------------

/**
 * Add or edit an expense. expense: an expense_list row, or null for a new one.
 * Paid expenses keep their payment; editing them needs expenses.edit_paid (the database checks).
 */
export function ExpenseDialog({ expense, onClose, onSaved }) {
  const { t } = useTranslate('expenses');
  const queryClient = useQueryClient();
  const { currencies, base, byCode, format } = useCurrencies();
  const categories = useExpenseCategories();
  const suppliers = useSupplierOptions();
  const places = useExpenseLocations();
  const isNew = !expense?.id;
  const today = toDateString(new Date());

  const [locationId, setLocationId] = useState(
    expense
      ? (expense.location_id ?? '')
      : (places.working.locationId ?? places.options[0]?.value ?? '')
  );
  const [categoryId, setCategoryId] = useState(expense?.category_id ?? '');
  const [payee, setPayee] = useState(expense?.payee ?? '');
  const [supplierId, setSupplierId] = useState(expense?.supplier_id ?? null);
  const [description, setDescription] = useState(expense?.description ?? '');
  const [reference, setReference] = useState(expense?.reference ?? '');
  const [spentOn, setSpentOn] = useState(expense?.spent_on ?? today);
  const [dueOn, setDueOn] = useState(expense?.due_on ?? '');
  const [currency, setCurrency] = useState(expense?.currency ?? base?.code ?? '');
  const [amount, setAmount] = useState(expense ? String(Number(expense.amount)) : '');
  const [rate, setRate] = useState(
    expense && expense.currency !== base?.code ? String(Number(expense.exchange_rate)) : ''
  );
  const [note, setNote] = useState(expense?.note ?? '');
  const [paidNow, setPaidNow] = useState(false);
  const [method, setMethod] = useState('cash');

  const code = currency || base?.code;
  const foreign = !!base && code !== base.code;
  const value = Number(amount);
  const rateValue = foreign ? Number(rate) || byCode[code]?.rate : 1;
  const preview = foreign ? toBase(value, rateValue, base?.decimals ?? 2) : null;
  const canPickLocation = places.options.length > 0;
  const ready =
    categoryId && payee.trim() && value > 0 && spentOn && (locationId || places.allLocations);

  // an archived category stays pickable on the expense that already uses it
  const categoryOptions = categories.tree.filter(
    (c) => c.is_active || c.id === expense?.category_id
  );

  const save = useMutation({
    mutationFn: () =>
      saveExpense({
        id: expense?.id,
        location_id: locationId || null,
        category_id: categoryId,
        payee: payee.trim(),
        supplier_id: supplierId,
        description: description.trim() || null,
        reference: reference.trim() || null,
        note: note.trim() || null,
        spent_on: spentOn,
        due_on: dueOn || null,
        currency: code,
        amount: value,
        exchange_rate: foreign && Number(rate) > 0 ? Number(rate) : null,
        ...(isNew && paidNow && { paid: { method, paid_on: spentOn <= today ? spentOn : today } }),
      }),
    meta: { silent: true },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: expenseKeys.all });
      toast.success(
        isNew
          ? t('{{number}} recorded', { number: saved.number })
          : t('{{number}} saved', { number: saved.number })
      );
      onSaved?.(saved);
      onClose();
    },
  });

  const supplierOptions = suppliers.data ?? [];

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) save.mutate();
        }}
      >
        <DialogTitle>
          {isNew ? t('Record an expense') : t('Edit {{number}}', { number: expense.number })}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {save.error && <Alert severity="error">{getErrorMessage(save.error)}</Alert>}
            {expense?.status === 'paid' && (
              <Alert severity="info">
                {t('This expense is paid: its payment doesn’t change.')}
              </Alert>
            )}

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                select
                required
                fullWidth
                label={t('Category')}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                {categoryOptions.map((c) => (
                  <MenuItem key={c.id} value={c.id} sx={{ pl: 2 + c.depth * 2 }}>
                    {categories.label(c.name)}
                  </MenuItem>
                ))}
              </TextField>
              {canPickLocation && (
                <TextField
                  select
                  fullWidth
                  label={t('Location')}
                  value={locationId}
                  disabled={!!expense?.register_session_id}
                  onChange={(e) => setLocationId(e.target.value)}
                  slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
                >
                  {places.options.map((o) => (
                    <MenuItem key={o.value || 'business'} value={o.value}>
                      {o.label}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            </Stack>

            <Autocomplete
              freeSolo
              options={supplierOptions}
              getOptionLabel={(o) => (typeof o === 'string' ? o : o.name)}
              inputValue={payee}
              onInputChange={(_e, text) => {
                setPayee(text);
                setSupplierId(supplierOptions.find((s) => s.name === text)?.id ?? null);
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  required
                  label={t('Paid to')}
                  helperText={
                    supplierId
                      ? t('A supplier')
                      : t('Who was paid: a supplier, a landlord, a company…')
                  }
                  slotProps={{ htmlInput: { ...params.inputProps, maxLength: 120 } }}
                />
              )}
            />

            <TextField
              label={t('Description')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 500 } }}
            />

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                required
                fullWidth
                type="date"
                label={t('Date')}
                value={spentOn}
                onChange={(e) => setSpentOn(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
              {!(isNew && paidNow) && (
                <TextField
                  fullWidth
                  type="date"
                  label={t('Due')}
                  value={dueOn}
                  onChange={(e) => setDueOn(e.target.value)}
                  helperText={t('Empty: due on the date')}
                  slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: spentOn } }}
                />
              )}
              <TextField
                fullWidth
                label={t('Reference')}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                helperText={t('Invoice or bill number')}
                slotProps={{ htmlInput: { maxLength: 80 } }}
              />
            </Stack>

            <Stack direction="row" spacing={2}>
              <TextField
                select
                label={t('Currency')}
                value={code ?? ''}
                onChange={(e) => {
                  setCurrency(e.target.value);
                  setRate('');
                }}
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
                label={t('Amount')}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                sx={{ flex: 1 }}
                slotProps={{ htmlInput: { min: 0, step: 'any' } }}
              />
              {foreign && (
                <TextField
                  type="number"
                  label={t('Rate')}
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                  placeholder={t('The day’s rate')}
                  sx={{ width: 150 }}
                  slotProps={{ htmlInput: { min: 0, step: 'any' }, inputLabel: { shrink: true } }}
                />
              )}
            </Stack>
            {foreign && preview != null && (
              <Typography variant="body2" sx={{ color: 'text.secondary', mt: -1 }}>
                {Number(rate) > 0
                  ? t('= {{amount}} at {{rate}} {{code}} per {{base}}', {
                      amount: format(preview, base.code),
                      rate,
                      code,
                      base: base.code,
                    })
                  : t('≈ {{amount}}: the rate of the expense’s date is used', {
                      amount: format(preview, base.code),
                    })}
              </Typography>
            )}

            <TextField
              multiline
              minRows={2}
              label={t('Note')}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 1000 } }}
            />

            {isNew && (
              <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <FormControlLabel
                  control={
                    <Switch checked={paidNow} onChange={(e) => setPaidNow(e.target.checked)} />
                  }
                  label={t('Already paid')}
                  sx={{ flex: 1 }}
                />
                {paidNow && (
                  <TextField
                    select
                    size="small"
                    label={t('Method')}
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                    sx={{ width: 180 }}
                    helperText={t('Not from a till’s drawer')}
                  >
                    {Object.entries(EXPENSE_METHODS).map(([key, label]) => (
                      <MenuItem key={key} value={key}>
                        {t(label)}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              </Stack>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button type="submit" variant="contained" loading={save.isPending} disabled={!ready}>
            {isNew ? t('Record') : t('Save')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
