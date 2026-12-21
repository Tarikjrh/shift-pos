import * as z from 'zod';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useQuery } from '@tanstack/react-query';
import { useBoolean } from 'minimal-shared/hooks';
import { zodResolver } from '@hookform/resolvers/zod';

import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';

import { paths } from 'src/routes/paths';
import { useRouter } from 'src/routes/hooks';
import { RouterLink } from 'src/routes/components';

import { useTranslate } from 'src/locales';
import { setupKeys, fetchSetupStatus } from 'src/api';

import { Iconify } from 'src/components/iconify';
import { Form, Field, schemaUtils } from 'src/components/hook-form';

import { getErrorMessage } from '../../utils';
import { signUp } from '../../context/supabase';
import { FormHead } from '../../components/form-head';

// ----------------------------------------------------------------------

/** Built inside the view so its messages are in the current language. */
export const signUpSchema = (t) =>
  z.object({
    firstName: z.string().min(1, { error: t('Enter your first name') }),
    lastName: z.string().min(1, { error: t('Enter your last name') }),
    email: schemaUtils.email(),
    password: z
      .string()
      .min(1, { error: t('Enter a password') })
      .min(8, { error: t('The password needs at least 8 characters') }),
  });

// ----------------------------------------------------------------------

export function SupabaseSignUpView() {
  const { t } = useTranslate('auth');
  const router = useRouter();

  const showPassword = useBoolean();

  const [errorMessage, setErrorMessage] = useState(null);

  const { data: setup, isPending: setupPending } = useQuery({
    queryKey: setupKeys.status,
    queryFn: fetchSetupStatus,
  });

  const defaultValues = {
    firstName: '',
    lastName: '',
    email: '',
    password: '',
  };

  const schema = useMemo(() => signUpSchema(t), [t]);

  const methods = useForm({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const {
    handleSubmit,
    formState: { isSubmitting },
  } = methods;

  const onSubmit = handleSubmit(async (data) => {
    try {
      await signUp({
        email: data.email,
        password: data.password,
        firstName: data.firstName,
        lastName: data.lastName,
      });

      router.push(paths.auth.verify);
    } catch (error) {
      console.error(error);
      const feedbackMessage = getErrorMessage(error);
      setErrorMessage(feedbackMessage);
    }
  });

  const renderForm = () => (
    <Box sx={{ gap: 3, display: 'flex', flexDirection: 'column' }}>
      <Box
        sx={{ display: 'flex', gap: { xs: 3, sm: 2 }, flexDirection: { xs: 'column', sm: 'row' } }}
      >
        <Field.Text
          name="firstName"
          label={t('First name')}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <Field.Text
          name="lastName"
          label={t('Last name')}
          slotProps={{ inputLabel: { shrink: true } }}
        />
      </Box>

      <Field.Text
        name="email"
        label={t('Email address')}
        slotProps={{ inputLabel: { shrink: true } }}
      />

      <Field.Text
        name="password"
        label={t('Password')}
        placeholder={t('8+ characters')}
        type={showPassword.value ? 'text' : 'password'}
        slotProps={{
          inputLabel: { shrink: true },
          input: {
            endAdornment: (
              <InputAdornment position="end">
                <IconButton
                  onClick={showPassword.onToggle}
                  edge="end"
                  aria-label={showPassword.value ? t('Hide password') : t('Show password')}
                >
                  <Iconify icon={showPassword.value ? 'solar:eye-bold' : 'solar:eye-closed-bold'} />
                </IconButton>
              </InputAdornment>
            ),
          },
        }}
      />

      <Button
        fullWidth
        color="inherit"
        size="large"
        type="submit"
        variant="contained"
        loading={isSubmitting}
        loadingIndicator={t('Creating the account…')}
      >
        {t('Create account')}
      </Button>
    </Box>
  );

  if (!setupPending && !setup?.needsSetup) {
    return (
      <>
        <FormHead
          title={t('Sign-up is closed')}
          description={t(
            'This business is already set up. Staff accounts are created by your admin.'
          )}
          sx={{ textAlign: { xs: 'center', md: 'left' } }}
        />
        <Button component={RouterLink} href={paths.auth.signIn} size="large" variant="outlined">
          {t('Back to sign in')}
        </Button>
      </>
    );
  }

  return (
    <>
      <FormHead
        title={t('Create the owner account')}
        description={
          <>
            {t('You’ll set up the business and become its admin. Already have an account?')}{' '}
            <Link component={RouterLink} href={paths.auth.signIn} variant="subtitle2">
              {t('Sign in')}
            </Link>
          </>
        }
        sx={{ textAlign: { xs: 'center', md: 'left' } }}
      />

      {!!errorMessage && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {errorMessage}
        </Alert>
      )}

      <Form methods={methods} onSubmit={onSubmit}>
        {renderForm()}
      </Form>
    </>
  );
}
