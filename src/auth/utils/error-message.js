// i18n-namespace: auth
import { tKey, fixedT } from 'src/locales/t-key';

// ----------------------------------------------------------------------

const t = fixedT('auth');

/** Supabase Auth error codes the sign-in / sign-up / password screens show, in the user's language. */
const AUTH_MESSAGES = {
  invalid_credentials: tKey('Wrong email or password.'),
  email_not_confirmed: tKey('Confirm your email first: open the link we sent you.'),
  user_already_exists: tKey('An account with this email already exists.'),
  email_exists: tKey('An account with this email already exists.'),
  weak_password: tKey('Choose a stronger password.'),
  same_password: tKey('Choose a password different from the current one.'),
  over_request_rate_limit: tKey('Too many attempts. Wait a moment and try again.'),
  over_email_send_rate_limit: tKey('Too many emails sent. Wait a moment and try again.'),
  signup_disabled: tKey('Sign-up is closed.'),
  user_banned: tKey('This account is blocked. Ask your admin.'),
};

export function getErrorMessage(error) {
  if (AUTH_MESSAGES[error?.code]) return t(AUTH_MESSAGES[error.code]);

  if (error?.name === 'AuthRetryableFetchError' || error instanceof TypeError) {
    return t('Cannot reach the server. Check your internet connection.');
  }

  if (error instanceof Error) {
    return error.message || error.name || t('Something went wrong.');
  }

  if (typeof error === 'string') {
    return error;
  }

  if (typeof error === 'object' && error !== null) {
    const errorMessage = error.message;
    if (typeof errorMessage === 'string') {
      return errorMessage;
    }
  }

  return t('Something went wrong.');
}
