import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import DialogTitle from '@mui/material/DialogTitle';
import Autocomplete from '@mui/material/Autocomplete';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { useCurrencies } from 'src/hooks';
import { useTranslate } from 'src/locales';
import { expenseKeys, getErrorMessage, saveRecurringExpense } from 'src/api';

import { toast } from 'src/components/snackbar';

import { REPEAT_UNITS, toDateString } from './expense-utils';
import { useSupplierOptions, useExpenseLocations, useExpenseCategories } from './expense-shared';

// ----------------------------------------------------------------------

/** Set up or edit a recurring expense (rent, generator subscription, internet…). */
export function RecurringExpenseDialog({ recurring, onClose }) {
  const { t } = useTranslate('expenses');
  const queryClient = useQueryClient();
  const { currencies, base } = useCurrencies();
  const categories = useExpenseCategories();
  const suppliers = useSupplierOptions();
  const places = useExpenseLocations();
  const isNew = !recurring?.id;

  const [name, setName] = useState(recurring?.name ?? '');
  const [locationId, setLocationId] = useState(
    recurring
      ? (recurring.location_id ?? '')
      : (places.working.locationId ?? places.options[0]?.value ?? '')
  );
  const [categoryId, setCategoryId] = useState(recurring?.category_id ?? '');
  const [payee, setPayee] = useState(recurring?.payee ?? '');
  const [supplierId, setSupplierId] = useState(recurring?.supplier_id ?? null);
  const [description, setDescription] = useState(recurring?.description ?? '');
  const [currency, setCurrency] = useState(recurring?.currency ?? base?.code ?? '');
  const [amount, setAmount] = useState(recurring ? String(Number(recurring.amount)) : '');
  const [every, setEvery] = useState(String(recurring?.every ?? 1));
  const [unit, setUnit] = useState(recurring?.unit ?? 'month');
  const [nextOn, setNextOn] = useState(recurring?.next_on ?? toDateString(new Date()));
  const [endsOn, setEndsOn] = useState(recurring?.ends_on ?? '');
  const [dueDays, setDueDays] = useState(String(recurring?.due_days ?? 0));

  const supplierOptions = suppliers.data ?? [];
  const value = Number(amount);
  const ready =
    name.trim() &&
    categoryId &&
    payee.trim() &&
    value > 0 &&
    Number(every) >= 1 &&
    nextOn &&
    (locationId || places.allLocations);

  const save = useMutation({
    mutationFn: () =>
      saveRecurringExpense({
        id: recurring?.id,
        name,
        location_id: locationId,
        category_id: categoryId,
        payee,
        supplier_id: supplierId,
        description,
        currency: currency || base?.code,
        amount: value,
        every,
        unit,
        next_on: nextOn,
        ends_on: endsOn,
        due_days: dueDays,
        is_active: recurring?.is_active ?? true,
      }),
    meta: { silent: true },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: expenseKeys.all });
      toast.success(isNew ? t('{{name}} added', { name }) : t('{{name}} saved', { name }));
      onClose();
    },
  });

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) save.mutate();
        }}
      >
        <DialogTitle>
          {isNew ? t('Add a recurring expense') : t('Edit {{name}}', { name: recurring.name })}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {save.error && <Alert severity="error">{getErrorMessage(save.error)}</Alert>}
            <TextField
              required
              autoFocus
              label={t('Name')}
              placeholder={t('Shop rent, generator subscription…')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 80 }, inputLabel: { shrink: true } }}
            />

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                select
                required
                fullWidth
                label={t('Category')}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                {categories.tree
                  .filter((c) => c.is_active || c.id === recurring?.category_id)
                  .map((c) => (
                    <MenuItem key={c.id} value={c.id} sx={{ paddingInlineStart: 2 + c.depth * 2 }}>
                      {categories.label(c.name)}
                    </MenuItem>
                  ))}
              </TextField>
              {places.options.length > 0 && (
                <TextField
                  select
                  fullWidth
                  label={t('Location')}
                  value={locationId}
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
                  slotProps={{ htmlInput: { ...params.inputProps, maxLength: 120 } }}
                />
              )}
            />

            <TextField
              label={t('Description')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              helperText={t('Empty: the name')}
              slotProps={{ htmlInput: { maxLength: 500 } }}
            />

            <Stack direction="row" spacing={2}>
              <TextField
                select
                label={t('Currency')}
                value={currency || base?.code || ''}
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
                label={t('Amount')}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                sx={{ flex: 1 }}
                helperText={t('Converted at the rate of each expense’s date')}
                slotProps={{ htmlInput: { min: 0, step: 'any' } }}
              />
            </Stack>

            <Stack direction="row" spacing={2}>
              <TextField
                required
                type="number"
                label={t('Every')}
                value={every}
                onChange={(e) => setEvery(e.target.value)}
                sx={{ width: 100 }}
                slotProps={{ htmlInput: { min: 1, max: unit === 'month' ? 24 : 52, step: 1 } }}
              />
              <TextField
                select
                label={t('Repeat')}
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                sx={{ width: 140 }}
              >
                {Object.entries(REPEAT_UNITS).map(([key, label]) => (
                  <MenuItem key={key} value={key}>
                    {t(label)}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                type="number"
                label={t('Due after (days)')}
                value={dueDays}
                onChange={(e) => setDueDays(e.target.value)}
                sx={{ flex: 1 }}
                slotProps={{ htmlInput: { min: 0, max: 365, step: 1 } }}
              />
            </Stack>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                required
                fullWidth
                type="date"
                label={t('Next date')}
                value={nextOn}
                onChange={(e) => setNextOn(e.target.value)}
                helperText={t('Monthly: the same day each month (the last day in shorter months)')}
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                fullWidth
                type="date"
                label={t('Ends on')}
                value={endsOn}
                onChange={(e) => setEndsOn(e.target.value)}
                helperText={t('Empty: no end')}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: nextOn } }}
              />
            </Stack>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button type="submit" variant="contained" loading={save.isPending} disabled={!ready}>
            {isNew ? t('Add') : t('Save')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
