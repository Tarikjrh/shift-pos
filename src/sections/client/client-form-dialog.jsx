import * as z from 'zod';
import { useForm } from 'react-hook-form';
import { useMemo, useState, useEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import DialogTitle from '@mui/material/DialogTitle';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';

import { formatPhone, isValidPhone, normalizePhone } from 'src/utils/phone';

import { useTranslate } from 'src/locales';
import { addClient, clientKeys, updateClient, CLIENT_LANGUAGES, findClientByPhone } from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Form, Field } from 'src/components/hook-form';

import { useClientTags } from './client-tags';
import { MONTHS, CONSENT_CHANNELS } from './client-utils';

// ----------------------------------------------------------------------

const THIS_YEAR = new Date().getFullYear();

/** The form's rules, with messages in the current language. */
const clientSchema = (t) =>
  z
    .object({
      first_name: z
        .string()
        .trim()
        .min(1, { error: t('First name is required') })
        .max(80),
      last_name: z.string().trim().max(80),
      phone: z
        .string()
        .trim()
        .max(40)
        .refine(isValidPhone, {
          error: t(
            'Use a Lebanese number (03 123 456, 70 123 456) or start with + and the country code'
          ),
        }),
      email: z.union([z.literal(''), z.email({ error: t('Enter a valid email') })]),
      birth_day: z.union([z.literal(''), z.number().int().min(1).max(31)]),
      birth_month: z.union([z.literal(''), z.number().int().min(1).max(12)]),
      birth_year: z
        .string()
        .trim()
        .refine((v) => !v || (/^\d{4}$/.test(v) && Number(v) >= 1900 && Number(v) <= THIS_YEAR), {
          error: t('A year between 1900 and {{year}}', { year: THIS_YEAR }),
        }),
      language: z.string(),
      tag_ids: z.array(z.string()),
      notes: z.string().trim().max(2000),
      sms_consent: z.boolean(),
      whatsapp_consent: z.boolean(),
      email_consent: z.boolean(),
    })
    .superRefine((v, ctx) => {
      if ((v.birth_day === '') !== (v.birth_month === '')) {
        ctx.addIssue({
          code: 'custom',
          path: [v.birth_day === '' ? 'birth_day' : 'birth_month'],
          message: t('Pick both the day and the month'),
        });
      }
      if (v.birth_year && v.birth_day === '') {
        ctx.addIssue({
          code: 'custom',
          path: ['birth_day'],
          message: t('Pick the day and month too'),
        });
      }
      if (v.birth_day !== '' && v.birth_month !== '') {
        const year = Number(v.birth_year) || 2000; // a leap year: 29 February is fine without a year
        if (new Date(year, v.birth_month, 0).getDate() < v.birth_day) {
          ctx.addIssue({ code: 'custom', path: ['birth_day'], message: t('Not a real date') });
        }
      }
    });

const toForm = (c, initial = {}) => ({
  first_name: c?.first_name ?? initial.first_name ?? '',
  last_name: c?.last_name ?? initial.last_name ?? '',
  phone: c?.phone ? formatPhone(c.phone) : (initial.phone ?? ''),
  email: c?.email ?? '',
  birth_day: c?.birth_day ?? '',
  birth_month: c?.birth_month ?? '',
  birth_year: c?.birth_year ? String(c.birth_year) : '',
  language: c?.language ?? '',
  tag_ids: c?.tag_ids ?? [],
  notes: c?.notes ?? '',
  sms_consent: c?.sms_consent ?? false,
  whatsapp_consent: c?.whatsapp_consent ?? false,
  email_consent: c?.email_consent ?? false,
});

/** The live client that already has this phone (ignoring `ownId`), looked up as you type. */
function usePhoneOwner(phone, ownId) {
  const [debounced, setDebounced] = useState(phone);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(phone), 350);
    return () => clearTimeout(timer);
  }, [phone]);

  const e164 = normalizePhone(debounced);
  const owner = useQuery({
    queryKey: clientKeys.byPhone(e164),
    queryFn: () => findClientByPhone(e164),
    enabled: !!e164,
    staleTime: 10_000,
  });
  return e164 && owner.data && owner.data.id !== ownId ? owner.data : null;
}

/**
 * Add or edit a client.
 *   client        null to add
 *   quick         name, phone and consent only (the till's quick create)
 *   initialValues { first_name, last_name, phone } for a new client (e.g. what was searched)
 *   onSaved(saved)          saved = { id, full_name, phone, visit_count }
 *   onUseExisting(client)   when given, a phone that's already taken offers "Use <name>"
 *                           instead of a link to the profile
 */
export function ClientFormDialog({
  client,
  quick = false,
  initialValues,
  onClose,
  onSaved,
  onUseExisting,
}) {
  const { t } = useTranslate('clients');
  const queryClient = useQueryClient();
  const isNew = !client;
  const schema = useMemo(() => clientSchema(t), [t]);
  const { live: liveTags, byId: tagsById } = useClientTags({ enabled: !quick });

  const methods = useForm({
    resolver: zodResolver(schema),
    defaultValues: toForm(client, initialValues),
  });

  const {
    watch,
    setValue,
    handleSubmit,
    formState: { isSubmitting },
  } = methods;

  const phoneOwner = usePhoneOwner(watch('phone'), client?.id);

  const save = useMutation({
    mutationFn: (values) => {
      const row = {
        ...values,
        phone: normalizePhone(values.phone) ?? '',
        birth_year: values.birth_year ? Number(values.birth_year) : null,
      };
      return isNew ? addClient(row) : updateClient({ id: client.id, ...row });
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: clientKeys.all });
      toast.success(
        isNew
          ? t('{{name}} added', { name: saved.full_name })
          : t('{{name}} saved', { name: saved.full_name })
      );
      onSaved?.(saved);
      onClose();
    },
  });

  const onSubmit = handleSubmit((values) => save.mutateAsync(values).catch(() => {}));

  // tags the client has that were deleted since stay on the client but aren't shown
  const tagOptions = liveTags.map((tag) => tag.id);
  const tagValue = watch('tag_ids').filter((id) => tagsById[id] && !tagsById[id].deleted_at);

  const consentFields = (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
        {t('Marketing messages')}
      </Typography>
      <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mb: 1 }}>
        {t('Turn on only what the client agreed to. We record who changed it and when.')}
      </Typography>
      <Box sx={{ columnGap: 2, display: 'flex', flexWrap: 'wrap' }}>
        {CONSENT_CHANNELS.map((c) => (
          <Field.Switch key={c.key} name={`${c.key}_consent`} label={t(c.label)} />
        ))}
      </Box>
    </Box>
  );

  const nameFields = (
    <Box sx={{ gap: 2, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
      <Field.Text
        name="first_name"
        label={t('First name')}
        autoFocus={isNew && !initialValues?.first_name}
      />
      <Field.Text name="last_name" label={t('Last name')} />
    </Box>
  );

  const phoneField = (
    <Box>
      <Field.Text
        name="phone"
        label={t('Phone')}
        placeholder="03 123 456"
        autoFocus={isNew && !!initialValues?.first_name}
        slotProps={{ htmlInput: { inputMode: 'tel' } }}
        helperText={t('Lebanese numbers as you say them; other countries with +')}
      />
      {phoneOwner && (
        <Alert
          severity="warning"
          sx={{ mt: 1 }}
          action={
            onUseExisting ? (
              <Button
                color="inherit"
                size="small"
                onClick={() => {
                  onUseExisting(phoneOwner);
                  onClose();
                }}
              >
                {t('Use {{name}}', { name: phoneOwner.full_name })}
              </Button>
            ) : (
              <Link
                component={RouterLink}
                href={paths.dashboard.clients.detail(phoneOwner.id)}
                color="inherit"
                variant="body2"
                sx={{ fontWeight: 600, alignSelf: 'center', mr: 1 }}
                onClick={onClose}
              >
                {t('Open')}
              </Link>
            )
          }
        >
          {t('{{name}} already has this number.', { name: phoneOwner.full_name })}
        </Alert>
      )}
    </Box>
  );

  return (
    <Dialog open fullWidth maxWidth={quick ? 'xs' : 'sm'} scroll="body" onClose={onClose}>
      <Form methods={methods} onSubmit={onSubmit}>
        <DialogTitle>
          {isNew
            ? quick
              ? t('New client')
              : t('Add client')
            : t('Edit {{name}}', { name: client.full_name })}
        </DialogTitle>
        <DialogContent>
          {quick ? (
            <Stack spacing={2.5} sx={{ pt: 1 }}>
              {phoneField}
              {nameFields}
              {consentFields}
            </Stack>
          ) : (
            <Stack spacing={2.5} sx={{ pt: 1 }}>
              {nameFields}
              <Box
                sx={{ gap: 2, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}
              >
                {phoneField}
                <Field.Text
                  name="email"
                  label={t('Email')}
                  slotProps={{ htmlInput: { inputMode: 'email' } }}
                />
              </Box>

              <Box
                sx={{
                  gap: 2,
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr 1fr', sm: '110px 1fr 100px 1fr' },
                }}
              >
                <Field.Select name="birth_day" label={t('Birthday')}>
                  <MenuItem value="">—</MenuItem>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <MenuItem key={d} value={d}>
                      {d}
                    </MenuItem>
                  ))}
                </Field.Select>
                <Field.Select name="birth_month" label={t('Month')}>
                  <MenuItem value="">—</MenuItem>
                  {MONTHS.map((m, i) => (
                    <MenuItem key={m} value={i + 1}>
                      {t(m)}
                    </MenuItem>
                  ))}
                </Field.Select>
                <Field.Text
                  name="birth_year"
                  label={t('Year')}
                  placeholder={t('optional')}
                  slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 4 } }}
                />
                <Field.Select
                  name="language"
                  label={t('Language')}
                  slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
                >
                  <MenuItem value="">{t('Business default')}</MenuItem>
                  {Object.entries(CLIENT_LANGUAGES).map(([code, label]) => (
                    <MenuItem key={code} value={code}>
                      {t(label)}
                    </MenuItem>
                  ))}
                </Field.Select>
              </Box>

              <Field.Autocomplete
                name="tag_ids"
                label={t('Tags')}
                multiple
                disableCloseOnSelect
                options={tagOptions}
                value={tagValue}
                onChange={(_e, ids) => {
                  const hidden = watch('tag_ids').filter((id) => !tagOptions.includes(id));
                  setValue('tag_ids', [...hidden, ...ids], { shouldDirty: true });
                }}
                getOptionLabel={(id) => tagsById[id]?.name ?? ''}
                renderOption={(props, id) => (
                  <li {...props} key={id}>
                    <Label variant="soft" color={tagsById[id]?.color}>
                      <span>{tagsById[id]?.name}</span>
                    </Label>
                  </li>
                )}
                noOptionsText={t('No tags yet: add them from the Tags button on the client list')}
              />

              <Field.Text
                name="notes"
                label={t('Important notes')}
                multiline
                minRows={2}
                placeholder={t('Allergies, preferences… shown at the top of the profile')}
              />

              <Divider sx={{ borderStyle: 'dashed' }} />
              {consentFields}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button type="submit" variant="contained" loading={isSubmitting}>
            {isNew ? t('Add client') : t('Save')}
          </Button>
        </DialogActions>
      </Form>
    </Dialog>
  );
}
