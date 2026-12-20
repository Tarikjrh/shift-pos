import * as z from 'zod';
import { useState } from 'react';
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

import { supabase } from 'src/lib/supabase';
import { useBranding } from 'src/theme/branding';
import { setupKeys, getErrorMessage, completeFirstRunSetup } from 'src/api';

import { Form, Field } from 'src/components/hook-form';

import { useAuthContext } from 'src/auth/hooks';
import { FormHead } from 'src/auth/components/form-head';

// ----------------------------------------------------------------------

const SetupSchema = z.object({
  firstName: z.string().trim().min(1, { error: 'Your first name is required' }),
  lastName: z.string().trim(),
  businessName: z.string().trim().min(1, { error: 'The business name is required' }),
  locationName: z.string().trim().min(1, { error: 'Name your first store' }),
  locationCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,6}$/, { error: '1–6 letters or digits, e.g. HM' }),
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
  const router = useRouter();
  const queryClient = useQueryClient();
  const branding = useBranding();
  const { user, checkUserSession } = useAuthContext();

  const [errorMessage, setErrorMessage] = useState(null);

  const [first = '', ...rest] = (user?.user_metadata?.display_name ?? '').trim().split(/\s+/);

  const methods = useForm({
    resolver: zodResolver(SetupSchema),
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
        title="Set up your business"
        description="You're the first person here, so you'll be the Admin. You can change all of this later in Settings."
      />

      {!!errorMessage && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {errorMessage}
        </Alert>
      )}

      <Form methods={methods} onSubmit={onSubmit}>
        <Box sx={{ gap: 3, display: 'flex', flexDirection: 'column' }}>
          <Typography variant="overline" sx={{ color: 'text.secondary' }}>
            You
          </Typography>

          <Box sx={{ gap: 2, display: 'flex', flexDirection: { xs: 'column', sm: 'row' } }}>
            <Field.Text name="firstName" label="First name" />
            <Field.Text name="lastName" label="Last name" />
          </Box>

          <Divider sx={{ borderStyle: 'dashed' }} />

          <Typography variant="overline" sx={{ color: 'text.secondary' }}>
            Business
          </Typography>

          <Field.Text name="businessName" label="Business name" />

          <Box sx={{ gap: 2, display: 'flex', flexDirection: { xs: 'column', sm: 'row' } }}>
            <Field.Text
              name="locationName"
              label="First store"
              placeholder="e.g. Hamra"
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
              label="Store code"
              helperText={`Used in receipt numbers, e.g. ${watch('locationCode') || 'HM'}-000123`}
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
            loadingIndicator="Setting up..."
          >
            Finish setup
          </Button>
        </Box>
      </Form>
    </>
  );
}
