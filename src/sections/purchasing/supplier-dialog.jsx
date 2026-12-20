import * as z from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import MenuItem from '@mui/material/MenuItem';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { useCurrencies } from 'src/hooks';
import { createSupplier, updateSupplier, purchasingKeys } from 'src/api';

import { toast } from 'src/components/snackbar';
import { Form, Field } from 'src/components/hook-form';

// ----------------------------------------------------------------------

const SupplierSchema = z.object({
  name: z.string().trim().min(1, { error: 'Name is required' }).max(120),
  contact_name: z.string().trim().max(120),
  phone: z.string().trim().max(40),
  email: z.union([z.literal(''), z.email({ error: 'Enter a valid email' })]),
  address: z.string().trim().max(500),
  currency: z.string().min(1, { error: 'Pick a currency' }),
  payment_terms: z.string().trim().max(120),
  notes: z.string().trim().max(2000),
  is_active: z.boolean(),
});

const toForm = (s, baseCode) => ({
  name: s?.name ?? '',
  contact_name: s?.contact_name ?? '',
  phone: s?.phone ?? '',
  email: s?.email ?? '',
  address: s?.address ?? '',
  currency: s?.currency ?? baseCode ?? 'USD',
  payment_terms: s?.payment_terms ?? '',
  notes: s?.notes ?? '',
  is_active: s?.is_active ?? true,
});

/** Add (supplier = null) or edit a supplier. onSaved(id) after saving. */
export function SupplierDialog({ supplier, onClose, onSaved }) {
  const queryClient = useQueryClient();
  const { currencies, base } = useCurrencies();
  const isNew = !supplier;

  const methods = useForm({
    resolver: zodResolver(SupplierSchema),
    defaultValues: toForm(supplier, base?.code),
  });

  const {
    handleSubmit,
    formState: { isSubmitting },
  } = methods;

  const save = useMutation({
    mutationFn: (values) =>
      isNew ? createSupplier(values) : updateSupplier({ id: supplier.id, ...values }),
    onSuccess: (saved, values) => {
      queryClient.invalidateQueries({ queryKey: purchasingKeys.all });
      toast.success(isNew ? `${values.name.trim()} added` : `${values.name.trim()} saved`);
      onSaved?.(saved.id);
      onClose();
    },
  });

  const onSubmit = handleSubmit((values) => save.mutateAsync(values).catch(() => {}));

  // a supplier may use a currency that was turned off since
  const currencyCodes = [
    ...new Set([
      ...currencies.map((c) => c.code),
      ...(supplier?.currency ? [supplier.currency] : []),
    ]),
  ];

  return (
    <Dialog open fullWidth maxWidth="sm" scroll="body" onClose={onClose}>
      <Form methods={methods} onSubmit={onSubmit}>
        <DialogTitle>{isNew ? 'Add supplier' : `Edit ${supplier.name}`}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <Field.Text name="name" label="Name" autoFocus={isNew} />
            <Box
              sx={{ gap: 2, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}
            >
              <Field.Text name="contact_name" label="Contact person" />
              <Field.Text name="phone" label="Phone" />
              <Field.Text name="email" label="Email" />
              <Field.Select
                name="currency"
                label="Currency"
                helperText="What they invoice in; new orders use it"
              >
                {currencyCodes.map((code) => (
                  <MenuItem key={code} value={code}>
                    {code}
                  </MenuItem>
                ))}
              </Field.Select>
            </Box>
            <Field.Text
              name="payment_terms"
              label="Payment terms"
              placeholder="e.g. 30 days, cash on delivery"
            />
            <Field.Text name="address" label="Address" multiline minRows={2} />
            <Field.Text name="notes" label="Notes" multiline minRows={2} />
            {!isNew && <Field.Switch name="is_active" label="Active (can receive new orders)" />}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" loading={isSubmitting}>
            {isNew ? 'Add supplier' : 'Save'}
          </Button>
        </DialogActions>
      </Form>
    </Dialog>
  );
}
