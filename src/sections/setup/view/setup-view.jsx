import * as z from 'zod';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Typography from '@mui/material/Typography';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';

import { useTranslate } from 'src/locales';
import { supabase } from 'src/lib/supabase';
import { useBranding } from 'src/theme/branding';
import { setupKeys, getErrorMessage, completeFirstRunSetup } from 'src/api';

import { Form, Field } from 'src/components/hook-form';

import { useAuthContext } from 'src/auth/hooks';
import { FormHead } from 'src/auth/components/form-head';

// ----------------------------------------------------------------------

const setupSchema = (t) =>
  z.object({
    firstName: z
      .string()
      .trim()
      .min(1, { error: t('Your first name is required') }),
    lastName: z.string().trim(),
    businessName: z
      .string()
      .trim()
      .min(1, { error: t('The business name is required') }),
    locationName: z
      .string()
      .trim()
      .min(1, { error: t('Name your first store') }),
    locationCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{1,6}$/, { error: t('1–6 letters or digits, e.g. HM') }),
  });

/** "Hamra Street" -> "HS", "Downtown" -> "DOWN" */
export function suggestLocationCode(name) {
  const words = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return '';
  if (words.length === 1) return words[0].slice(0, 4);
  return words
    .map((w) => w[0])
    .join('')
    .slice(0, 6);
}

// ----------------------------------------------------------------------

export function SetupView() {
  const { t } = useTranslate('settings');
  const router = useRouter();
  const queryClient = useQueryClient();
  const branding = useBranding();
  const { user, checkUserSession } = useAuthContext();

  const [errorMessage, setErrorMessage] = useState(null);

  const [first = '', ...rest] = (user?.user_metadata?.display_name ?? '').trim().split(/\s+/);

  const schema = useMemo(() => setupSchema(t), [t]);

  const methods = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      firstName: first,
      lastName: rest.join(' '),
      businessName: branding.name && branding.name !== 'My Business' ? branding.name : '',
      locationName: '',
      locationCode: '',
    },
  });

  const {
    watch,
    setValue,
    handleSubmit,
    getFieldState,
    formState: { isSubmitting },
  } = methods;

  const onSubmit = handleSubmit(async (data) => {
    setErrorMessage(null);
    try {
      await completeFirstRunSetup(data);

      // New token: the access token hook now adds the Admin role and permissions.
      await supabase.auth.refreshSession();
      await checkUserSession?.();
      await branding.refresh();
      queryClient.invalidateQueries({ queryKey: setupKeys.status });

      router.replace(paths.dashboard.root);
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    }
  });

  return (
    <>
      <FormHead
        title={t('Set up your business')}
        description={t(
          'You’re the first person here, so you’ll be the Admin. You can change all of this later in Settings.'
        )}
      />

      {!!errorMessage && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {errorMessage}
        </Alert>
      )}

      <Form methods={methods} onSubmit={onSubmit}>
        <Box sx={{ gap: 3, display: 'flex', flexDirection: 'column' }}>
          <Typography variant="overline" sx={{ color: 'text.secondary' }}>
            {t('You')}
          </Typography>

          <Box sx={{ gap: 2, display: 'flex', flexDirection: { xs: 'column', sm: 'row' } }}>
            <Field.Text name="firstName" label={t('First name')} />
            <Field.Text name="lastName" label={t('Last name')} />
          </Box>

          <Divider sx={{ borderStyle: 'dashed' }} />

          <Typography variant="overline" sx={{ color: 'text.secondary' }}>
            {t('Business')}
          </Typography>

          <Field.Text name="businessName" label={t('Business name')} />

          <Box sx={{ gap: 2, display: 'flex', flexDirection: { xs: 'column', sm: 'row' } }}>
            <Field.Text
              name="locationName"
              label={t('First store')}
              placeholder={t('e.g. Hamra')}
              onChange={(event) => {
                const name = event.target.value;
                setValue('locationName', name, {
                  shouldValidate: getFieldState('locationName').isTouched,
                });
                if (!getFieldState('locationCode').isDirty) {
                  setValue('locationCode', suggestLocationCode(name));
                }
              }}
            />
            <Field.Text
              name="locationCode"
              label={t('Store code')}
              helperText={t('Used in receipt numbers, e.g. {{example}}', {
                example: `${watch('locationCode') || 'HM'}-000123`,
              })}
              sx={{ maxWidth: { sm: 180 } }}
              slotProps={{ htmlInput: { style: { textTransform: 'uppercase' }, maxLength: 6 } }}
            />
          </Box>

          <Button
            fullWidth
            size="large"
            type="submit"
            variant="contained"
            loading={isSubmitting}
            loadingIndicator={t('Setting up…')}
          >
            {t('Finish setup')}
          </Button>
        </Box>
      </Form>
    </>
  );
}
